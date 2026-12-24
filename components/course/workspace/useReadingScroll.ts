"use client";

import { useCallback, useEffect, useRef } from "react";
import { useStableCallback } from "@/hooks/useStableCallback";

/** How far the student scrolls one way before the page's bars answer. */
const TRAVEL_PX = 24;
/** A scroll this soon after a touch or the wheel is theirs (its glide included). */
const BY_HAND_MS = 1200;
/** Hiding a bar in the last screenful would shrink the page under their eyes. */
const NEAR_END_PX = 160;
const HANDS = ["touchstart", "touchmove", "wheel"] as const;

/**
 * Phones: the student reads on ("down") or goes back ("up"), by hand — never
 * the page gliding to a question by itself. The Workspace slides its tab bar
 * away and back with it. `watch` takes the element that scrolls, `onScroll`
 * its scroll events.
 */
export function useReadingScroll(onDirection: ((direction: "up" | "down") => void) | undefined) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const track = useRef({ top: 0, travel: 0, touchedAt: 0, said: null as "up" | "down" | null });
  const touched = useCallback(() => {
    track.current.touchedAt = Date.now();
  }, []);

  const watch = useCallback(
    (node: HTMLDivElement | null) => {
      if (node === scroller.current) return;
      HANDS.forEach((hand) => scroller.current?.removeEventListener(hand, touched));
      HANDS.forEach((hand) => node?.addEventListener(hand, touched, { passive: true }));
      scroller.current = node;
      track.current = { top: node?.scrollTop ?? 0, travel: 0, touchedAt: 0, said: null };
    },
    [touched]
  );
  useEffect(() => () => watch(null), [watch]);

  const onScroll = useStableCallback(() => {
    const node = scroller.current;
    if (!node || !onDirection) return;
    const now = track.current;
    const top = node.scrollTop;
    const step = top - now.top;
    now.top = top;
    // It adds up while the direction holds; a turn starts it over.
    now.travel = step * now.travel >= 0 ? now.travel + step : step;
    const byHand = Date.now() - now.touchedAt < BY_HAND_MS;
    let direction: "up" | "down" | null = null;
    if (top <= 8) direction = "up";
    else if (byHand && now.travel > TRAVEL_PX && node.scrollHeight - top - node.clientHeight > NEAR_END_PX) direction = "down";
    else if (byHand && now.travel < -TRAVEL_PX) direction = "up";
    if (!direction || direction === now.said) return;
    now.said = direction;
    onDirection(direction);
  });

  return { watch, onScroll };
}
