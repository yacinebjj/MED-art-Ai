"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from "react";
import type { LucideIcon } from "lucide-react";
import { CopilotAttachmentTray } from "@/components/assistant/CopilotAttachmentTray";
import { CopilotFilePickers, CopilotMenu, type CopilotFilePickersHandle, type CopilotMenuRow } from "@/components/assistant/CopilotAttachMenu";
import { CopilotComposerField, useComposerShape, visibleComposerMaxHeight, type CopilotComposerFieldHandle } from "@/components/assistant/CopilotComposerField";
import { ArrowDown, ArrowUp, AudioLines, Loader2, Mic, Plus, Square, X } from "@/components/assistant/CopilotIcons";
import { CopilotLengthCounter } from "@/components/assistant/CopilotParts";
import { CopilotPopover, CopilotSheet } from "@/components/assistant/CopilotSheet";
import { VoiceMeter } from "@/components/assistant/VoiceMeter";
import { useFittingText } from "@/components/assistant/calm/useFittingText";
import { useTouchLight } from "@/components/assistant/calm/useTouchLight";
import { COMPOSER_FIELD_MAX_CHARS, type ComposerDictation } from "@/hooks/useComposerDictation";
import type { CopilotAttachments, CopilotPickKind } from "@/hooks/useCopilotAttachments";
import { useStableCallback } from "@/hooks/useStableCallback";
import { COPILOT_MESSAGE_MAX_CHARS } from "@/lib/chat-constants";
import { haptic } from "@/lib/haptics";
import { tAssistant } from "@/lib/translations/assistant";
import { cn } from "@/lib/utils";
import { sharedAudioContext } from "@/lib/voice/mic";

/** What the next message will be (Mode Tableau, an answer mode): one chip above the text, its × to let go of it. */
export interface CalmDockChip {
  id: string;
  icon: LucideIcon;
  label: string;
  badge?: string | null;
  onRemove: () => void;
  removeLabel: string;
}

export interface CalmDockMenu {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the host adds to the photos, the camera, the files and the audio. */
  groups: CopilotMenuRow[][];
  /** The page it shows instead of its first one (the Workspace's answer modes, its sources). */
  page?: { id: string; node: ReactNode } | null;
}

/**
 * Both Copilots' bar, and everything that belongs to it: what is armed or
 * joined to the next message, « + » and its menu, the text, dictation, voice,
 * send and stop, the arrow back to the end. It floats over the conversation,
 * which passes behind its glass; only the bar takes the taps. What a Copilot
 * adds comes as a prop, never as a second version.
 */
export function CalmDock({
  language,
  phone,
  dockRef,
  fieldRef,
  className,
  style,
  value,
  onValueChange,
  onSubmit,
  onFocusChange,
  placeholders,
  rightToLeft,
  busy,
  onStop,
  files,
  onFilesPicked,
  dictation,
  onVoice,
  arrow,
  onToEnd,
  chips,
  menu,
  tour,
}: {
  language: "fr" | "en";
  /** The menu is a sheet from the bottom edge, not a card above the « + ». */
  phone: boolean;
  dockRef: RefObject<HTMLDivElement>;
  fieldRef: RefObject<CopilotComposerFieldHandle>;
  /** How far the bar stands from the bottom edge: the host's (the keyboard, a tab bar). */
  className?: string;
  style?: CSSProperties;
  value: string;
  onValueChange: (value: string) => void;
  onSubmit: () => void;
  onFocusChange?: (focused: boolean) => void;
  /** From the longest to the shortest: the first that holds on one line is shown. */
  placeholders: readonly string[];
  /** The conversation is in Arabic: an empty field already waits on the right. */
  rightToLeft: boolean;
  busy: boolean;
  onStop: () => void;
  files: Pick<CopilotAttachments, "items" | "add" | "remove" | "preparing" | "hasReady">;
  onFilesPicked?: () => void;
  dictation: ComposerDictation;
  onVoice: () => void;
  /** The way back to the end shows: the page is moving, away from it. */
  arrow: boolean;
  onToEnd: () => void;
  chips: CalmDockChip[];
  menu: CalmDockMenu;
  tour?: { bar?: string; plus?: string };
}) {
  const { recording, transcribing, supported } = dictation;
  const plus = useRef<HTMLButtonElement>(null);
  const pickers = useRef<CopilotFilePickersHandle>(null);

  // One row while the text holds on one line and nothing is joined to it.
  const [multiline, setMultiline] = useState(false);
  const shape = useComposerShape(multiline, files.items.length > 0, fieldRef, chips.map((chip) => chip.id).join());
  const setShapeHub = shape.hubRef;
  const [hub, setHub] = useState<HTMLDivElement | null>(null);
  const hubRef = useCallback(
    (node: HTMLDivElement | null) => {
      setShapeHub(node);
      setHub(node);
    },
    [setShapeHub]
  );
  useTouchLight(hub);
  const placeholder = useFittingText(hub, placeholders, !recording);

  // The field gives way to the level meter without a blur of its own.
  const onFocusChangeRef = useRef(onFocusChange);
  onFocusChangeRef.current = onFocusChange;
  useEffect(() => {
    if (recording) onFocusChangeRef.current?.(false);
  }, [recording]);

  // Enter waits for a clip to be written and for the answer to be whole, as the button does.
  const submit = useStableCallback(() => {
    if (!busy && !transcribing) onSubmit();
  });

  // On a phone the bar stands lower while the student writes (the keyboard, the Workspace's tab bar gone). A button
  // pressed took the focus at once: the bar came back up before the tap was made, and « Send » sent nothing. The text
  // keeps the focus until the tap, then lets it go first: a word still being composed is written before it is sent.
  // Dropping a file or a mode leaves the keyboard where it is.
  const writesOnPhone = () => {
    const field = fieldRef.current?.element();
    return phone && Boolean(field) && document.activeElement === field;
  };
  function keepFocusWhilePressed(event: ReactMouseEvent<HTMLDivElement>) {
    if ((event.target as Element).closest("button") && writesOnPhone()) event.preventDefault();
  }
  function leaveFieldOnTap(event: ReactMouseEvent<HTMLDivElement>) {
    if ((event.target as Element).closest(".copilot-bar button, .calm-down") && writesOnPhone()) fieldRef.current?.element()?.blur();
  }

  /** The menu closes and the phone's own picker opens, inside the tap (iOS asks for it). */
  function pick(kind: CopilotPickKind) {
    menu.onOpenChange(false);
    pickers.current?.open(kind);
  }

  // Too long, the button stays: tapping it says why, the red counter shows by how much.
  const canSend = (value.trim().length > 0 || files.hasReady) && !files.preparing;
  const menuLabel = tAssistant("addAttachment", language);
  const menuPage = menu.page?.id ?? "root";
  const menuBody = menu.page ? menu.page.node : <CopilotMenu language={language} onPick={pick} groups={menu.groups} />;

  return (
    <div ref={dockRef} className={cn("calm-dock", className)} style={style} onMouseDown={keepFocusWhilePressed} onClickCapture={leaveFieldOnTap}>
      <button
        type="button"
        className="calm-down"
        data-on={arrow ? "" : undefined}
        tabIndex={arrow ? 0 : -1}
        onClick={() => {
          haptic();
          onToEnd();
        }}
        aria-label={busy ? tAssistant("newResponseInProgress", language) : tAssistant("backToBottom", language)}
      >
        <ArrowDown />
      </button>
      <CopilotLengthCounter length={value.length} max={COPILOT_MESSAGE_MAX_CHARS} />
      <div className="calm-dock-in">
        <div
          ref={hubRef}
          data-tour={tour?.bar}
          data-expanded={shape.expanded || undefined}
          className="calm-hub"
          onClick={(event: ReactMouseEvent<HTMLDivElement>) => {
            // The whole bar is the field: a tap beside the words writes too.
            const target = event.target as HTMLElement;
            if (target === event.currentTarget || target.matches(".copilot-bar, .copilot-bar-field, .calm-chips")) fieldRef.current?.focus();
          }}
        >
          <div className="calm-lights" aria-hidden="true">
            <i className="calm-glow" />
            <i className="calm-light" />
            <div className="calm-rim">
              <i className="calm-light" data-rim="" />
            </div>
          </div>

          {chips.length > 0 && (
            <div data-rides="" className="calm-chips">
              {chips.map((chip) => (
                <span key={chip.id} className="calm-armed">
                  <chip.icon />
                  <b>{chip.label}</b>
                  {chip.badge && <em>{chip.badge}</em>}
                  <button
                    type="button"
                    className="touch-target"
                    onClick={() => {
                      haptic();
                      chip.onRemove();
                    }}
                    aria-label={chip.removeLabel}
                  >
                    <X />
                  </button>
                </span>
              ))}
            </div>
          )}
          <CopilotAttachmentTray items={files.items} onRemove={files.remove} onAddPhotos={() => pickers.current?.open("photos")} language={language} />

          {/* « + », the text, the microphone and voice/send on one row, the text on its own above them once it needs more
              (useComposerShape, .copilot-bar): one structure for both, the field never leaves and the keyboard stays up. */}
          <div className="copilot-bar">
            <div className="copilot-bar-plus">
              <button
                ref={plus}
                type="button"
                data-tour={tour?.plus}
                className="calm-ib"
                onClick={() => {
                  haptic();
                  menu.onOpenChange(!menu.open);
                }}
                disabled={recording}
                aria-label={menuLabel}
                aria-expanded={menu.open}
                aria-haspopup="dialog"
              >
                <Plus className="calm-plus" />
              </button>
            </div>

            <div className="copilot-bar-field">
              {recording ? (
                <VoiceMeter stream={dictation.stream} label={tAssistant("listening", language)} />
              ) : (
                // Its letters are never under 16 px: iOS Safari would zoom the page as it takes the focus.
                <CopilotComposerField
                  ref={fieldRef}
                  value={value}
                  onValueChange={onValueChange}
                  maxHeight={visibleComposerMaxHeight}
                  maxLength={COMPOSER_FIELD_MAX_CHARS}
                  onSubmit={submit}
                  onMultilineChange={setMultiline}
                  onLinesChange={shape.onLinesChange}
                  onFocus={() => onFocusChange?.(true)}
                  onBlur={() => onFocusChange?.(false)}
                  dir={rightToLeft && !value ? "rtl" : "auto"}
                  aria-label={tAssistant("composerPlaceholder", language)}
                  placeholder={placeholder}
                  className="calm-field"
                />
              )}
            </div>

            <div className="copilot-bar-tools">
              <button
                type="button"
                className="calm-ib"
                title={supported ? (recording ? (language === "en" ? "Stop (Ctrl+M)" : "Arrêter (Ctrl+M)") : language === "en" ? "Dictate (Ctrl+M)" : "Dicter (Ctrl+M)") : undefined}
                onClick={() => {
                  haptic();
                  dictation.toggle();
                }}
                disabled={!supported || transcribing}
                aria-label={recording ? tAssistant("stopDictation", language) : tAssistant("startDictation", language)}
              >
                {transcribing ? <Loader2 className="animate-spin" /> : recording ? <Square className="!h-4 !w-4 fill-current" /> : <Mic />}
              </button>

              {/* One place for three: voice while there is nothing to send, Send once there is (what is being said is
                  written, then sent), Stop while an answer is written. The old one leaves at once: a fast second tap never lands on it. */}
              <div className="calm-slot">
                {busy ? (
                  <button
                    key="stop"
                    type="button"
                    className="calm-ib calm-stop"
                    onClick={() => {
                      haptic();
                      onStop();
                    }}
                    aria-label={tAssistant("stopGeneration", language)}
                  >
                    <i />
                  </button>
                ) : canSend || recording || transcribing ? (
                  <button
                    key="send"
                    type="button"
                    className="calm-ib calm-send"
                    onClick={() => {
                      if (!recording) return submit();
                      haptic();
                      dictation.send();
                    }}
                    disabled={transcribing}
                    aria-label={tAssistant("sendMessage", language)}
                  >
                    <ArrowUp />
                  </button>
                ) : (
                  <button
                    key="voice"
                    type="button"
                    className="calm-ib calm-voice"
                    onClick={() => {
                      haptic();
                      // Started inside the tap: iOS keeps an audio context created later suspended.
                      sharedAudioContext();
                      onVoice();
                    }}
                    disabled={!supported}
                    aria-label={language === "en" ? "Voice mode" : "Mode vocal"}
                    title={language === "en" ? "Voice mode (talk with the Copilot)" : "Mode vocal (conversation à la voix)"}
                  >
                    <AudioLines />
                  </button>
                )}
              </div>
            </div>
          </div>

          <CopilotPopover open={menu.open && !phone} onOpenChange={menu.onOpenChange} label={menuLabel} page={menuPage} anchor={plus}>
            {menuBody}
          </CopilotPopover>
        </div>
      </div>

      <CopilotFilePickers
        ref={pickers}
        onFiles={(picked) => {
          onFilesPicked?.();
          files.add(picked);
          if (!phone) fieldRef.current?.focus();
        }}
      />
      <CopilotSheet open={menu.open && phone} onOpenChange={menu.onOpenChange} label={menuLabel} page={menuPage}>
        {menuBody}
      </CopilotSheet>
    </div>
  );
}
