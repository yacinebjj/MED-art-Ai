"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { sharedAudioContext } from "@/lib/voice/mic";

/** One dot's diameter and the distance between two dot centres, in CSS px. */
const DOT = 3.5;
const PITCH = 7.5;
/** Dots in the widest row (odd: one sits on the centre). */
const MAX_DOTS = 35;
/** A new level enters at the centre this often and travels outward. */
const SAMPLE_MS = 45;

/**
 * The live recording row shown in place of the text field while the student
 * dictates (both Copilots): a calm row of dots in the centre that reacts to
 * the REAL microphone level — silence is a fine dotted line; a syllable
 * stretches the centre dots into soft capsules and the wave travels outward,
 * fading toward the ends. No timer, no red light. Drawn on one canvas at the
 * screen's pixel density, ~22 times a second, on the shared AudioContext
 * (lib/voice/mic.ts); without Web Audio it breathes gently instead.
 */
export function VoiceMeter({ stream, label, className }: { stream: MediaStream | null; label: string; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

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

    // levels[0] is the newest (the centre), levels[k] the one k steps out.
    const levels = new Array<number>((MAX_DOTS + 1) / 2).fill(0);
    const draw = () => {
      context2d.clearRect(0, 0, width, height);
      context2d.fillStyle = getComputedStyle(canvas).color;
      let count = Math.min(MAX_DOTS, Math.floor(width / PITCH));
      if (count % 2 === 0) count -= 1;
      if (count < 1) return;
      const half = (count - 1) / 2;
      const centre = width / 2;
      for (let i = -half; i <= half; i++) {
        const distance = Math.abs(i);
        const reach = half === 0 ? 0 : distance / half;
        // The ends taper and fade: the wave lives in the centre.
        const taper = 1 - 0.45 * reach * reach;
        const dotHeight = Math.max(DOT, levels[distance] * (height - 2) * taper);
        context2d.globalAlpha = 1 - 0.6 * Math.pow(reach, 1.6);
        const x = centre + i * PITCH - DOT / 2;
        const y = (height - dotHeight) / 2;
        context2d.beginPath();
        if (typeof context2d.roundRect === "function") context2d.roundRect(x, y, DOT, dotHeight, DOT / 2);
        else context2d.rect(x, y, DOT, dotHeight);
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
          // Speech RMS sits around 0.02–0.3: two square roots lift it into view; a floor keeps room noise flat.
          const lifted = Math.sqrt(Math.sqrt(sum / samples.length)) * 1.6 - 0.12;
          target = Math.min(1, Math.max(0, lifted));
        } else {
          target = 0.16 + 0.12 * Math.sin(now / 260);
        }
        // Fast attack, slow release: syllables pop, pauses glide down.
        smoothed += (target - smoothed) * (target > smoothed ? 0.6 : 0.2);
        levels.pop();
        levels.unshift(smoothed);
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
      className={cn("flex h-11 w-full min-w-0 flex-1 basis-0 items-center justify-center px-1 animate-in fade-in-0 duration-200", className)}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <canvas ref={canvasRef} aria-hidden className="h-8 w-full min-w-0 flex-1 basis-0 text-slate-800 dark:text-white" />
    </div>
  );
}
