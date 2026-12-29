"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { animate, motion, useInView, useMotionTemplate, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion";
import { cn } from "@/lib/utils";

/**
 * Visual building blocks of the landing page. Every effect degrades
 * gracefully: `prefers-reduced-motion` disables tilt / magnetism / particles /
 * counters' animation, and touch devices (no hover) never get pointer effects.
 */

export const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Calm motion for something that enters: shown in place at once, by the stylesheet. Not by the first render: the server
 * can't know the visitor's setting, so a first render that depended on it differed from the page received, and React
 * threw that page away to build it a second time.
 */
const STILL = "motion-reduce:!transform-none motion-reduce:!opacity-100";

/**
 * Fade + rise when scrolled into view (once). Opacity and position only: the
 * blur it also animated repainted every revealing section on every frame —
 * a stutter while scrolling, worst on iPhones.
 */
export function Reveal({ children, delay = 0, className, y = 24 }: { children: ReactNode; delay?: number; className?: string; y?: number }) {
  return (
    <motion.div
      className={cn(className, STILL)}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.7, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

/** Word-by-word headline reveal. */
export function RevealWords({ text, className, wordClassName, delay = 0 }: { text: string; className?: string; wordClassName?: string; delay?: number }) {
  const words = text.split(" ");
  return (
    <span className={className}>
      {words.map((word, i) => (
        <span key={`${word}-${i}`} className="inline-block overflow-hidden pb-[0.12em] align-bottom">
          <motion.span
            className={cn("inline-block", wordClassName, STILL)}
            initial={{ y: "110%", opacity: 0 }}
            animate={{ y: "0%", opacity: 1 }}
            transition={{ duration: 0.8, delay: delay + i * 0.06, ease: EASE }}
          >
            {word}
            {i < words.length - 1 ? " " : ""}
          </motion.span>
        </span>
      ))}
    </span>
  );
}

function useCanHover(): boolean {
  const [canHover, setCanHover] = useState(false);
  useEffect(() => {
    setCanHover(window.matchMedia("(hover: hover) and (pointer: fine)").matches);
  }, []);
  return canHover;
}

/** 3D tilt that follows the pointer, with a moving specular highlight. */
export function TiltCard({ children, className, max = 10, glare = true }: { children: ReactNode; className?: string; max?: number; glare?: boolean }) {
  const reduce = useReducedMotion();
  const canHover = useCanHover();
  const enabled = canHover && !reduce;
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const rotateX = useSpring(useTransform(py, [0, 1], [max, -max]), { stiffness: 180, damping: 18 });
  const rotateY = useSpring(useTransform(px, [0, 1], [-max, max]), { stiffness: 180, damping: 18 });
  const glareX = useTransform(px, [0, 1], ["0%", "100%"]);
  const glareY = useTransform(py, [0, 1], ["0%", "100%"]);
  const glareBg = useMotionTemplate`radial-gradient(circle at ${glareX} ${glareY}, rgba(255,255,255,0.16), transparent 55%)`;

  return (
    <motion.div
      className={cn("relative [transform-style:preserve-3d]", className)}
      style={enabled ? { rotateX, rotateY, transformPerspective: 1100 } : undefined}
      onPointerMove={(e) => {
        if (!enabled) return;
        const rect = e.currentTarget.getBoundingClientRect();
        px.set((e.clientX - rect.left) / rect.width);
        py.set((e.clientY - rect.top) / rect.height);
      }}
      onPointerLeave={() => {
        px.set(0.5);
        py.set(0.5);
      }}
    >
      {children}
      {enabled && glare && <motion.div aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit]" style={{ background: glareBg }} />}
    </motion.div>
  );
}

/** Button/link pulled toward the cursor while hovered. */
export function MagneticLink({ href, children, className, strength = 0.35 }: { href: string; children: ReactNode; className?: string; strength?: number }) {
  const reduce = useReducedMotion();
  const canHover = useCanHover();
  const x = useSpring(0, { stiffness: 260, damping: 18 });
  const y = useSpring(0, { stiffness: 260, damping: 18 });
  return (
    <motion.div
      style={{ x, y }}
      className="inline-flex"
      onPointerMove={(e) => {
        if (!canHover || reduce) return;
        const rect = e.currentTarget.getBoundingClientRect();
        x.set((e.clientX - rect.left - rect.width / 2) * strength);
        y.set((e.clientY - rect.top - rect.height / 2) * strength);
      }}
      onPointerLeave={() => {
        x.set(0);
        y.set(0);
      }}
    >
      <Link href={href} className={className}>
        {children}
      </Link>
    </motion.div>
  );
}

/** Large soft light following the cursor across the whole page (desktop only). */
export function CursorGlow() {
  const reduce = useReducedMotion();
  const canHover = useCanHover();
  const x = useSpring(-500, { stiffness: 120, damping: 24 });
  const y = useSpring(-500, { stiffness: 120, damping: 24 });
  useEffect(() => {
    if (!canHover || reduce) return;
    const move = (e: PointerEvent) => {
      x.set(e.clientX);
      y.set(e.clientY);
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, [canHover, reduce, x, y]);
  if (!canHover || reduce) return null;
  return (
    <motion.div
      aria-hidden
      className="pointer-events-none fixed left-0 top-0 z-0 h-[36rem] w-[36rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(34,211,238,0.10),rgba(139,92,246,0.06)_40%,transparent_70%)]"
      style={{ x, y }}
    />
  );
}

/**
 * Lightweight canvas particle field ("neurons"): dots with links between
 * close neighbours.
 *
 * PERFORMANCE (2026-11-13, "micro-stutters on iPhone"): a canvas redrawn on
 * every frame is main-thread work that competes with the page's own
 * scrolling. Phones, tablets and calm motion get ONE still frame (redrawn
 * only on resize). Desktop pointers get the slow drift at ~30 fps (a drift
 * this slow reads the same at half the frames), paused off screen and in a
 * hidden tab.
 */
export function ParticleField({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const animated = !reduce && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    let raf = 0;
    let width = 0;
    let height = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const count = window.innerWidth < 640 ? 34 : 70;
    const particles = Array.from({ length: count }, () => ({
      x: Math.random(),
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.00035,
      vy: (Math.random() - 0.5) * 0.00035,
      r: Math.random() * 1.4 + 0.4,
    }));
    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < particles.length; i++) {
        const a = particles[i];
        const ax = a.x * width;
        const ay = a.y * height;
        for (let j = i + 1; j < particles.length; j++) {
          const b = particles[j];
          const dx = ax - b.x * width;
          const dy = ay - b.y * height;
          const d2 = dx * dx + dy * dy;
          if (d2 < 120 * 120) {
            ctx.strokeStyle = `rgba(34,211,238,${0.12 * (1 - Math.sqrt(d2) / 120)})`;
            ctx.lineWidth = 0.6;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(b.x * width, b.y * height);
            ctx.stroke();
          }
        }
        ctx.fillStyle = "rgba(165,243,252,0.65)";
        ctx.beginPath();
        ctx.arc(ax, ay, a.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    const resize = () => {
      const nextWidth = canvas.clientWidth;
      const nextHeight = canvas.clientHeight;
      // iOS fires resize as its toolbars collapse while scrolling: a height-only nudge keeps
      // the bitmap (a few % of stretch on tiny dots) instead of reallocating it mid-scroll.
      if (width > 0 && nextWidth === width && Math.abs(nextHeight - height) < 160) return;
      width = nextWidth;
      height = nextHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    };
    resize();
    window.addEventListener("resize", resize);
    if (!animated) {
      return () => window.removeEventListener("resize", resize);
    }

    const FRAME_MS = 1000 / 30;
    let last = 0;
    let timer = 0;
    const tick = (now: number) => {
      // A few ms of slack: on a 60 Hz screen every other frame lands ~33.3 ms on, a hair either side of
      // FRAME_MS — a strict test skips half of them and the drift falls to 20 fps.
      if (now - last < FRAME_MS - 4) {
        raf = requestAnimationFrame(tick);
        return;
      }
      // Frames skipped in between still move the dots by the time that really passed.
      const steps = last === 0 ? 1 : Math.min(4, Math.round((now - last) / (1000 / 60)));
      last = now;
      for (const p of particles) {
        p.x = (p.x + p.vx * steps + 1) % 1;
        p.y = (p.y + p.vy * steps + 1) % 1;
      }
      draw();
      // Sleep through the display frames in between (60–144 Hz) instead of waking the page on each of
      // them: the timer asks for a frame just before the next ~30 fps slot.
      timer = window.setTimeout(() => {
        raf = requestAnimationFrame(tick);
      }, FRAME_MS - 8);
    };
    // Only animate while the canvas is on screen AND the tab is visible.
    let onScreen = true;
    const sync = () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      last = 0;
      if (onScreen && document.visibilityState === "visible") raf = requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      sync();
    });
    observer.observe(canvas);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [reduce]);
  return <canvas ref={canvasRef} aria-hidden className={cn("pointer-events-none h-full w-full", className)} />;
}

/** Counts up to `value` when scrolled into view. */
export function NumberTicker({ value, suffix = "", prefix = "", className }: { value: number; suffix?: string; prefix?: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-60px" });
  const reduce = useReducedMotion();
  // Never the final value here, even with calm motion: the first render must be the server's (see STILL).
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    if (reduce) {
      setDisplay(value);
      return;
    }
    if (!inView) return;
    const controls = animate(0, value, { duration: 1.6, ease: EASE, onUpdate: (v) => setDisplay(Math.round(v)) });
    return () => controls.stop();
  }, [inView, value, reduce]);
  return (
    <span ref={ref} className={cn("tabular-nums", className)}>
      {prefix}
      {display}
      {suffix}
    </span>
  );
}

/**
 * Pulsing dot of a section's badge. It pulses only while on screen: a section waiting to be revealed is at opacity 0, and
 * there the browser ran the six pulses itself, sixty times a second, for as long as the visitor read the top of the page.
 */
function PulseDot() {
  const ref = useRef<HTMLSpanElement>(null);
  const onScreen = useInView(ref);
  return <span ref={ref} className={cn("h-1.5 w-1.5 rounded-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.9)]", onScreen && "animate-pulse")} />;
}

export function SectionHeading({ eyebrow, title, subtitle, className }: { eyebrow: string; title: ReactNode; subtitle?: ReactNode; className?: string }) {
  return (
    <Reveal className={cn("mx-auto max-w-3xl text-center", className)}>
      <span className="inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-400/5 px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.2em] text-cyan-300">
        <PulseDot />
        {eyebrow}
      </span>
      <h2 className="mt-5 text-balance text-3xl font-black tracking-tight text-white sm:text-5xl">{title}</h2>
      {subtitle && <p className="mx-auto mt-5 max-w-2xl text-pretty text-base text-slate-400 sm:text-lg">{subtitle}</p>}
    </Reveal>
  );
}

/** Gradient-clipped text. */
export function GradientText({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("bg-gradient-to-r from-cyan-300 via-sky-400 to-violet-400 bg-clip-text text-transparent", className)}>{children}</span>;
}

/** Glass panel with a soft glowing border. */
export function GlassPanel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "relative rounded-3xl border border-white/10 bg-white/[0.035] shadow-[0_0_0_1px_rgba(255,255,255,0.02),0_30px_80px_-30px_rgba(0,0,0,0.8)] backdrop-blur-xl",
        className
      )}
    >
      {children}
    </div>
  );
}
