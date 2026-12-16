"use client";

import { memo, useContext, useEffect, useMemo, useRef } from "react";
import { FigureRegistryContext } from "@/lib/medical-figure-registry";
import { fetchTopicImages } from "@/lib/medical-image-client";
import { replyImageTopic } from "@/lib/reply-image-topic";

const TOPIC_ENTRY = "topic";
/** After every figure of the reply: the gallery interleaves the figures' own alternatives with these, round by round. */
const AFTER_FIGURES = Number.MAX_SAFE_INTEGER;

/**
 * A finished reply's topic pictures (lib/reply-image-topic.ts,
 * lib/medical-topic-images.ts) added to its gallery
 * (components/assistant/ReplyImageGallery.tsx) — so a medical explanation is
 * illustrated even when the model wrote few figures or none. Asked once the
 * reply's end comes into view (an old reply far up the thread asks nothing),
 * once per topic for the whole visit (lib/medical-image-client.ts). Renders
 * only an invisible marker, and nothing at all for a reply with no topic.
 */
export const TopicImages = memo(function TopicImages({ markdown, question }: { markdown: string; question?: string | null }) {
  const registry = useContext(FigureRegistryContext);
  const query = useMemo(() => replyImageTopic(markdown, question), [markdown, question]);
  const subjects = query ? query.candidates.join("\u0001") : "";
  const lang = query?.lang;
  const marker = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const node = marker.current;
    if (!registry || !subjects || !lang || !node) return;
    let live = true;
    const load = () => {
      void fetchTopicImages(subjects.split("\u0001"), lang).then((images) => {
        if (live && images.length > 0) registry.register(TOPIC_ENTRY, AFTER_FIGURES, images, true);
      });
    };
    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === "undefined") load();
    else {
      observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          observer?.disconnect();
          observer = null;
          load();
        },
        { rootMargin: "600px 0px" }
      );
      observer.observe(node);
    }
    return () => {
      live = false;
      observer?.disconnect();
      registry.unregister(TOPIC_ENTRY);
    };
  }, [registry, subjects, lang]);

  // One pixel tall (a zero-size target is not reported the same way by every engine), taking no room.
  return query ? <span ref={marker} aria-hidden="true" className="pointer-events-none -mt-px block h-px w-full" /> : null;
});
