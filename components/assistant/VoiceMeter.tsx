"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { sharedAudioContext } from "@/lib/voice/mic";

/** One bar (2.5 px) and the gap after it, in CSS px. */
const BAR_WIDTH = 2.5;
const BAR_GAP = 2.5;
/** A new level enters on the right this often; older ones scroll left. */
const SAMPLE_MS = 55;
/** Silence still draws a fine line of dots, never an empty strip. */
const MIN_LEVEL = 0.06;
/** Enough history for the widest composer. */
const HISTORY = 320;

function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  return `${minutes}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

/**
 * The live recording strip shown in place of the text field while the
 * student dictates (both Copilots): a calm monochrome waveform of the REAL
 * microphone level — fine rounded bars in the text's own colour, the newest
 * on the right, older ones fading out to the left — a small red recording dot
 * and the elapsed time. Drawn on one canvas at the screen's pixel density, a
 * few times per second of speech (never one DOM node per bar), on the shared
 * AudioContext (lib/voice/mic.ts). Without Web Audio (some embedded
 * webviews) it breathes gently instead of sitting dead.
 */
export function VoiceMeter({ stream, label, className }: { stream: MediaStream | null; label: string; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const startedAt = performance.now();
    const interval = window.setInterval(() => setSeconds(Math.floor((performance.now() - startedAt) / 1000)), 250);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context2d = canvas?.getContext("2d");
    if (!canvas || !context2d) return;

    let width = 0;
    let height = 0;
    const resize = () => {
      const ratio = Math.min(3, window.devicePixelRatio || 1);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      context2d.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(canvas);

    const levels = new Array<number>(HISTORY).fill(MIN_LEVEL);
    const draw = () => {
      context2d.clearRect(0, 0, width, height);
      context2d.fillStyle = getComputedStyle(canvas).color;
      const pitch = BAR_WIDTH + BAR_GAP;
      const count = Math.min(HISTORY, Math.floor((width + BAR_GAP) / pitch));
      const fadeSpan = Math.min(72, width * 0.35);
      for (let i = 0; i < count; i++) {
        const level = levels[HISTORY - count + i];
        const x = width - (count - i) * pitch + BAR_GAP;
        const barHeight = Math.max(BAR_WIDTH, level * height);
        context2d.globalAlpha = x < fadeSpan ? Math.max(0, x / fadeSpan) : 1;
        const y = (height - barHeight) / 2;
        context2d.beginPath();
        if (typeof context2d.roundRect === "function") context2d.roundRect(x, y, BAR_WIDTH, barHeight, BAR_WIDTH / 2);
        else context2d.rect(x, y, BAR_WIDTH, barHeight);
        context2d.fill();
      }
      context2d.globalAlpha = 1;
    };

    let frame = 0;
    let source: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    const audio = stream ? sharedAudioContext() : null;
    try {
      if (audio && stream) {
        analyser = audio.createAnalyser();
        analyser.fftSize = 1024;
        source = audio.createMediaStreamSource(stream);
        source.connect(analyser);
      }
    } catch {
      analyser = null;
    }
    const samples = analyser ? new Uint8Array(analyser.fftSize) : null;
    let smoothed = 0;
    let lastSampleAt = 0;
    const tick = (now: number) => {
      if (now - lastSampleAt >= SAMPLE_MS) {
        lastSampleAt = now;
        let target: number;
        if (analyser && samples) {
          analyser.getByteTimeDomainData(samples);
          let sum = 0;
          for (let i = 0; i < samples.length; i++) {
            const value = (samples[i] - 128) / 128;
            sum += value * value;
          }
          // Speech RMS sits around 0.02–0.3: two square roots lift it into view.
          target = Math.min(1, Math.sqrt(Math.sqrt(sum / samples.length)) * 1.55);
        } else {
          target = 0.18 + 0.12 * Math.sin(now / 260);
        }
        // Fast attack, slow release: syllables pop up, pauses glide down.
        smoothed += (target - smoothed) * (target > smoothed ? 0.55 : 0.18);
        levels.shift();
        levels.push(Math.max(MIN_LEVEL, smoothed));
        draw();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      try {
        source?.disconnect();
        analyser?.disconnect();
      } catch {
        // Already disconnected.
      }
    };
  }, [stream]);

  return (
    <div
      className={cn("flex h-11 w-full min-w-0 flex-1 basis-0 items-center gap-2.5 pl-1.5 pr-1 animate-in fade-in-0 duration-200", className)}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <span aria-hidden className="relative flex h-2 w-2 shrink-0">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-500/60 [animation-duration:1.6s]" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-rose-500" />
      </span>
      <canvas ref={canvasRef} aria-hidden className="h-7 w-full min-w-0 flex-1 basis-0 text-slate-800 dark:text-white/90" />
      <span aria-hidden className="shrink-0 text-[13px] font-medium tabular-nums text-slate-500 dark:text-white/55">
        {formatClock(seconds)}
      </span>
    </div>
  );
}
