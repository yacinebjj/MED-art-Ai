"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import {
  COPILOT_DOCUMENT_MAX_CHARS,
  COPILOT_MAX_IMAGES,
  copilotAttachmentKind,
  copilotAttachmentSummary,
  prepareCopilotAudio,
  type CopilotImage,
  type CopilotMessageAttachment,
} from "@/lib/copilot-attachments";
import { prepareCopilotImage } from "@/lib/assistant/image-resize";
import { loadUploads } from "@/lib/on-demand";
import { MAX_UPLOAD_FILE_BYTES, MAX_UPLOAD_FILE_MB } from "@/lib/upload-limits";

/** What a "+" tile asks the file picker for (components/assistant/CopilotAttachMenu.tsx). */
export type CopilotPickKind = "photos" | "camera" | "files" | "audio";

/** One file staged in the composer, until the message leaves with it. */
export type CopilotTrayItem =
  | { id: string; kind: "image"; fileName: string; status: "preparing" | "ready"; dataUrl?: string; thumbUrl?: string }
  | { id: string; kind: "pdf"; fileName: string; status: "preparing" | "ready"; text?: string; path?: string }
  | { id: string; kind: "audio"; fileName: string; status: "preparing" | "ready"; dataUrl?: string };

/** The staged files as one message sends them. */
export interface CopilotTakenAttachments {
  attachment: CopilotMessageAttachment;
  /** "📎 3 images · cours.pdf" — names the files in the conversation. */
  summary: string;
  /** The images' small copies (the sent bubble, the saved conversation). */
  thumbs: string[];
  pdf?: { fileName: string; text: string; path?: string };
  audio?: { dataUrl: string; fileName: string };
  images: CopilotImage[];
}

let nextId = 0;
const newId = () => `att-${Date.now().toString(36)}-${(nextId += 1)}`;

/**
 * The composer's staged files, the same in both Copilots: up to five images
 * (each downsized and given a small copy, one decode at a time: a phone
 * photo is ~50 MB of pixels), with or without one PDF (uploaded to the
 * student's storage while they type), or one audio file on its own — the
 * routes read an audio clip alone. Removing a file that is still being
 * prepared drops its result. `take()` hands the ready files to a message
 * and empties the tray.
 */
export function useCopilotAttachments(onError: (title: string, description: string) => void) {
  const [items, setItems] = useState<CopilotTrayItem[]>([]);
  const itemsRef = useRef<CopilotTrayItem[]>([]);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  // One image decodes at a time.
  const imageQueue = useRef<Promise<void>>(Promise.resolve());

  const commit = useCallback((update: (current: CopilotTrayItem[]) => CopilotTrayItem[]) => {
    const next = update(itemsRef.current);
    itemsRef.current = next;
    setItems(next);
  }, []);

  /** Writes a prepared file back — unless it was removed meanwhile. */
  const settle = useCallback(
    (id: string, patch: Partial<CopilotTrayItem> | null) => {
      if (!itemsRef.current.some((item) => item.id === id)) return;
      commit((current) => (patch ? current.map((item) => (item.id === id ? ({ ...item, ...patch } as CopilotTrayItem) : item)) : current.filter((item) => item.id !== id)));
    },
    [commit]
  );

  const add = useCallback(
    (files: File[]) => {
      for (const file of files) {
        const kind = copilotAttachmentKind(file);
        if (!kind) {
          onErrorRef.current("Format non pris en charge", "Joins une image, un PDF ou un audio (note vocale).");
          continue;
        }
        if (kind === "image") {
          const staged = itemsRef.current.filter((item) => item.kind === "image").length;
          if (staged >= COPILOT_MAX_IMAGES) {
            onErrorRef.current(`${COPILOT_MAX_IMAGES} images au maximum`, "Les images en trop n'ont pas été ajoutées à ce message.");
            break;
          }
          const id = newId();
          // An audio clip travels alone: an image takes its place.
          commit((current) => [...current.filter((item) => item.kind !== "audio"), { id, kind: "image", fileName: file.name || "image.jpg", status: "preparing" }]);
          imageQueue.current = imageQueue.current.then(async () => {
            if (!itemsRef.current.some((item) => item.id === id)) return;
            try {
              const prepared = await prepareCopilotImage(file);
              settle(id, { status: "ready", dataUrl: prepared.dataUrl, thumbUrl: prepared.thumbUrl });
            } catch (error) {
              settle(id, null);
              onErrorRef.current("Image non jointe", error instanceof Error ? error.message : "Cette image n'a pas pu être lue.");
            }
          });
          continue;
        }
        if (kind === "pdf") {
          if (file.size > MAX_UPLOAD_FILE_BYTES) {
            onErrorRef.current("Fichier trop lourd", `Un PDF joint fait ${MAX_UPLOAD_FILE_MB} Mo au plus.`);
            continue;
          }
          const id = newId();
          // One document per message, never beside an audio clip.
          commit((current) => [...current.filter((item) => item.kind === "image"), { id, kind: "pdf", fileName: file.name || "document.pdf", status: "preparing" }]);
          void loadUploads().then((uploads) => uploads.uploadDocumentDirect(file)).then(
            (uploaded) => settle(id, { status: "ready", text: uploaded.text.slice(0, COPILOT_DOCUMENT_MAX_CHARS), ...(uploaded.path ? { path: uploaded.path } : {}) }),
            (error: unknown) => {
              settle(id, null);
              onErrorRef.current("Document non joint", error instanceof Error ? error.message : "Impossible d'importer ce document.");
            }
          );
          continue;
        }
        const id = newId();
        // An audio clip is heard on its own: it replaces everything staged.
        commit(() => [{ id, kind: "audio", fileName: file.name || "audio", status: "preparing" }]);
        void prepareCopilotAudio(file).then(
          (clip) => settle(id, { status: "ready", dataUrl: clip.dataUrl, fileName: clip.fileName }),
          (error: unknown) => {
            settle(id, null);
            onErrorRef.current("Audio non joint", error instanceof Error ? error.message : "Cet audio n'a pas pu être lu.");
          }
        );
      }
    },
    [commit, settle]
  );

  const remove = useCallback((id: string) => commit((current) => current.filter((item) => item.id !== id)), [commit]);
  const clear = useCallback(() => commit(() => []), [commit]);

  /** The ready files for the message being sent; the tray empties. Null when nothing is ready. */
  const take = useCallback((): CopilotTakenAttachments | null => {
    const ready = itemsRef.current.filter((item) => item.status === "ready");
    if (ready.length === 0) return null;
    const images: CopilotImage[] = [];
    const thumbs: string[] = [];
    let pdf: CopilotTakenAttachments["pdf"];
    let audio: CopilotTakenAttachments["audio"];
    for (const item of ready) {
      if (item.kind === "image" && item.dataUrl) {
        images.push({ dataUrl: item.dataUrl, fileName: item.fileName });
        thumbs.push(item.thumbUrl ?? item.dataUrl);
      } else if (item.kind === "pdf" && item.text !== undefined) {
        pdf = { fileName: item.fileName, text: item.text, ...(item.path ? { path: item.path } : {}) };
      } else if (item.kind === "audio" && item.dataUrl) {
        audio = { dataUrl: item.dataUrl, fileName: item.fileName };
      }
    }
    commit(() => []);
    const attachment: CopilotMessageAttachment = {
      ...(images.length > 0 ? { images } : {}),
      ...(pdf ? { document: pdf } : {}),
      ...(audio ? { audio } : {}),
    };
    return {
      attachment,
      summary: copilotAttachmentSummary({ images: images.length, pdf: pdf?.fileName, audio: audio?.fileName }),
      thumbs,
      images,
      ...(pdf ? { pdf } : {}),
      ...(audio ? { audio } : {}),
    };
  }, [commit]);

  // One object for as long as nothing changes: a memoized composer takes it whole.
  return useMemo(
    () => ({ items, add, remove, clear, take, preparing: items.some((item) => item.status === "preparing"), hasReady: items.some((item) => item.status === "ready") }),
    [items, add, remove, clear, take]
  );
}

export type CopilotAttachments = ReturnType<typeof useCopilotAttachments>;
