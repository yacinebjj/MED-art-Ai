"use client";

import { Component, createContext, useContext, useState, type ReactNode, type RefObject } from "react";
import type { LessonPicture } from "@/lib/explication-pictures/markers";
import { useLanguage } from "@/providers/LanguageProvider";

/**
 * The illustrations of an Explication (lib/explication-pictures), each one
 * alone, right under the block it illustrates: picture N where marker
 * [IMG_N] stands, and nowhere else. Nothing is written with it; what it shows
 * is read aloud by a screen reader. The frame is skipped by the reading
 * surface's text index (data-reading-skip).
 */

const NONE: readonly LessonPicture[] = [];
export const LessonPicturesContext = createContext(NONE);

/** On a slow connection a picture may fail once: asked again after a while, then its place closes. */
const RETRY_MS = 4_000;
const MAX_TRIES = 3;

function Picture({ src, w, h, alt }: LessonPicture) {
  const [tries, setTries] = useState(1);
  /** The last try failed: its place stays blank until the next one, without the browser's broken image. */
  const [failed, setFailed] = useState(false);
  if (tries > MAX_TRIES) return null;

  function onError() {
    setFailed(true);
    setTimeout(() => {
      setFailed(false);
      setTries(tries + 1);
    }, tries < MAX_TRIES ? RETRY_MS : 0);
  }

  return (
    <figure data-reading-skip="" className="explication-picture not-prose">
      {/* eslint-disable-next-line @next/next/no-img-element -- already cut and compressed to its size, behind a signed link: next/image would copy it through the optimiser */}
      <img key={tries} src={src} width={w} height={h} alt={alt} loading="lazy" decoding="async" draggable={false} className={failed ? "invisible" : undefined} onError={onError} />
    </figure>
  );
}

/** The pictures of one block, by their numbers ("3 4"). A number that has no picture shows nothing. */
export function ExplicationPictures({ numbers }: { numbers: string }) {
  const pictures = useContext(LessonPicturesContext);
  return numbers.split(" ").map((number) => {
    const picture = pictures.find(({ n }) => n === Number(number));
    return picture ? <Picture key={picture.src} {...picture} /> : null;
  });
}

/** Above the lesson while its pictures are drawn: it can be read already. */
export function PicturesComing() {
  const { language } = useLanguage();
  return (
    <p role="status" data-reading-skip="" className="explication-pictures-status mb-[1.6em] text-[0.8em] leading-snug text-slate-500 dark:text-slate-400">
      {language === "en"
        ? "The illustrations of this lesson are being drawn: they will take their places in the text by themselves."
        : "Les illustrations du cours sont en cours de dessin : elles se placeront d'elles-mêmes dans le texte."}
    </p>
  );
}

/** Most browsers keep the line being read in its place when something comes in above it. Safari does not. */
const holdsPlaceItself = () => typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("overflow-anchor", "auto");

interface HoldPlaceProps {
  /** Another object each time something comes in, or goes away, above or in the lesson. */
  shown: object;
  scroller: RefObject<HTMLElement | null>;
  body: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/** Keeps the line being read under the student's eyes when the pictures, or the line that announces them, come in above it. */
export class HoldPlace extends Component<HoldPlaceProps> {
  getSnapshotBeforeUpdate(previous: HoldPlaceProps): { block: Element; top: number } | null {
    const scroller = this.props.scroller.current;
    const body = this.props.body.current;
    // At the very top nothing is being held, as in the browsers that do it themselves.
    if (previous.shown === this.props.shown || !scroller || !body || scroller.scrollTop <= 0 || holdsPlaceItself()) return null;
    const isPage = scroller === document.scrollingElement || scroller === document.documentElement;
    const line = isPage ? 0 : scroller.getBoundingClientRect().top;
    for (const block of Array.from(body.querySelectorAll(".medical-markdown > *"))) {
      const box = block.getBoundingClientRect();
      if (box.height > 0 && box.bottom > line) return { block, top: box.top };
    }
    return null;
  }

  componentDidUpdate(_previous: HoldPlaceProps, _state: unknown, place: { block: Element; top: number } | null): void {
    const scroller = this.props.scroller.current;
    if (scroller && place?.block.isConnected) scroller.scrollTop += place.block.getBoundingClientRect().top - place.top;
  }

  render(): ReactNode {
    return this.props.children;
  }
}
