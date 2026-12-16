"use client";

import { memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ImageStrip, MAX_TILES, MIN_TILES } from "@/components/assistant/ReplyImageGallery";
import { FigureRegistryContext } from "@/lib/medical-figure-registry";
import { fetchTopicImages } from "@/lib/medical-image-client";
import type { VerifiedMedicalImage } from "@/lib/medical-images";
import { TOPIC_WINDOW, replyImageTopic, type ReplyImageTopic } from "@/lib/reply-image-topic";

const TOPIC_ENTRY = "topic";
const NO_IMAGES: readonly VerifiedMedicalImage[] = [];
const NO_SRCS: readonly string[] = [];
const noSubscription = () => () => undefined;
/** A reply still being written is read again every this many characters while it names no subject. */
const RECHECK_CHARS = 600;
/** An older reply asks for its pictures this far before it scrolls into view. */
const AHEAD = "800px 0px";
/** Within this of the thread's end, the student is following it (the hosts' own rule). */
const FOLLOWING_PX = 120;

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function scrollParent(node: HTMLElement): HTMLElement | null {
  for (let element = node.parentElement; element; element = element.parentElement) {
    const { overflowY } = getComputedStyle(element);
    if (overflowY === "auto" || overflowY === "scroll") return element;
  }
  return null;
}

/** Whether the browser itself keeps the reading place in this thread when content above it grows (Safari never does; a thread may opt out). */
function anchorsScroll(scroller: HTMLElement): boolean {
  return (getComputedStyle(scroller) as CSSStyleDeclaration & { overflowAnchor?: string }).overflowAnchor === "auto";
}

/**
 * The reply's topic pictures, above it, as ChatGPT shows its images (product
 * order 2026-12-16): many verified pictures of the subject from several open
 * repositories (lib/medical-topic-images.ts), on every medical explanation,
 * without the student asking.
 *  - the subject is settled while the reply is written (its first
 *    TOPIC_WINDOW characters — lib/reply-image-topic.ts) and asked for at
 *    once: the pictures arrive with the reply, not after it;
 *  - two lookups side by side: the encyclopedia and museum pictures first,
 *    the slower PubMed Central figures added to the strip when they arrive;
 *  - an older reply asks only as it comes near (one request per topic for
 *    the whole visit — lib/medical-image-client.ts);
 *  - no placeholder: the strip opens once it has pictures, without moving
 *    what the student reads (a reply followed to its end stays at its end);
 *  - a figure of the reply is never repeated here, and the gallery under the
 *    reply never repeats these (lib/medical-figure-registry.ts).
 * Nothing at all for a reply with no topic (a QCM, a clinical case, a short
 * answer). Outside what is copied or saved from the reply.
 */
export const TopicImages = memo(function TopicImages({
  markdown,
  question,
  streaming,
  dir,
}: {
  markdown: string;
  question?: string | null;
  streaming: boolean;
  dir?: string;
}) {
  const registry = useContext(FigureRegistryContext);

  // The subject: frozen as soon as the reply being written names it; read once from a finished reply.
  const [frozen, setFrozen] = useState<ReplyImageTopic | null>(null);
  const nextCheck = useRef(TOPIC_WINDOW);
  useEffect(() => {
    if (!streaming || frozen || markdown.length < nextCheck.current) return;
    const found = replyImageTopic(markdown, question);
    if (found) setFrozen(found);
    else nextCheck.current = markdown.length + RECHECK_CHARS;
  }, [streaming, frozen, markdown, question]);
  const settled = useMemo(() => (streaming || frozen ? null : replyImageTopic(markdown, question)), [streaming, frozen, markdown, question]);
  const topic = frozen ?? settled;
  const subjects = topic ? topic.candidates.join("\u0001") : "";
  const lang = topic?.lang;

  const markerRef = useRef<HTMLSpanElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  // A reply being written asks at once; an older one as it comes near.
  const [near, setNear] = useState(streaming);
  useEffect(() => {
    const marker = markerRef.current;
    if (near || !subjects || !marker) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setNear(true);
      },
      // The thread itself as the root: a margin on the page's viewport doesn't reach inside a scrolled thread.
      { root: scrollParent(marker), rootMargin: AHEAD }
    );
    observer.observe(marker);
    return () => observer.disconnect();
  }, [near, subjects]);

  const [main, setMain] = useState<readonly VerifiedMedicalImage[]>(NO_IMAGES);
  const [pmc, setPmc] = useState<readonly VerifiedMedicalImage[]>(NO_IMAGES);
  useEffect(() => {
    if (!near || !subjects || !lang) return;
    let live = true;
    const list = subjects.split("\u0001");
    void fetchTopicImages(list, lang, "main").then((images) => {
      if (live && images.length > 0) setMain(images);
    });
    void fetchTopicImages(list, lang, "pmc").then((images) => {
      if (live && images.length > 0) setPmc(images);
    });
    return () => {
      live = false;
      setMain(NO_IMAGES);
      setPmc(NO_IMAGES);
    };
  }, [near, subjects, lang]);

  const all = useMemo(() => {
    if (pmc.length === 0) return main;
    const seen = new Set(main.map((image) => image.src));
    return main.concat(pmc.filter((image) => !seen.has(image.src)));
  }, [main, pmc]);

  // Reserved in the reply's registry: its gallery won't show them again.
  useEffect(() => {
    if (!registry || all.length === 0) return;
    registry.register(TOPIC_ENTRY, Number.MAX_SAFE_INTEGER, all, true);
    return () => registry.unregister(TOPIC_ENTRY);
  }, [registry, all]);
  const figures = useSyncExternalStore(
    registry ? registry.subscribe : noSubscription,
    () => registry?.shown() ?? NO_SRCS,
    () => NO_SRCS
  );
  const images = useMemo(() => {
    const visible = figures.length > 0 ? all.filter((image) => !figures.includes(image.src)) : all;
    return visible.length >= MIN_TILES ? visible.slice(0, MAX_TILES) : NO_IMAGES;
  }, [all, figures]);
  const ready = images.length > 0;

  // Opening the strip doesn't move what the student reads: following the reply's end, the end stays in
  // view; reading below the strip, the text stays put. Either way it opens at once, out of sight.
  const [open, setOpen] = useState(false);
  const [instant, setInstant] = useState(false);
  const keep = useRef<"end" | "below" | null>(null);
  useEffect(() => {
    if (ready === open) return;
    if (ready) {
      const marker = markerRef.current;
      const scroller = marker ? scrollParent(marker) : null;
      let how: "end" | "below" | null = null;
      if (marker && scroller) {
        if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < FOLLOWING_PX) how = "end";
        else if (marker.getBoundingClientRect().top < scroller.getBoundingClientRect().top) how = "below";
      }
      keep.current = how;
      setInstant(how !== null);
    }
    setOpen(ready);
  }, [ready, open]);
  useBrowserLayoutEffect(() => {
    const how = keep.current;
    const marker = markerRef.current;
    const box = boxRef.current;
    keep.current = null;
    if (!open || !how || !marker || !box) return;
    const scroller = scrollParent(marker);
    if (!scroller) return;
    if (how === "end") scroller.scrollTop = scroller.scrollHeight;
    else if (!anchorsScroll(scroller)) scroller.scrollTop += box.getBoundingClientRect().height;
  }, [open]);

  if (!topic) return null;
  return (
    <>
      {/* One pixel tall (a zero-size target is not reported the same way by every engine), taking no room. */}
      <span ref={markerRef} aria-hidden="true" className="pointer-events-none -mb-px block h-px w-full" />
      <div
        ref={boxRef}
        className={`grid ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}${instant ? "" : " transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none"}`}
      >
        <div className="min-h-0 overflow-hidden">{open && <ImageStrip images={images} dir={dir} variant="top" className="mb-4" />}</div>
      </div>
    </>
  );
});
