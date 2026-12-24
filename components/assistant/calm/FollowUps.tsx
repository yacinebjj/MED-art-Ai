"use client";

import { memo, useContext } from "react";
import { ChevronRight } from "@/components/assistant/CopilotIcons";
import { haptic } from "@/lib/haptics";
import { dominantDirection } from "@/lib/text-direction";
import type { FollowUps as FollowUpList } from "@/lib/reply-follow-ups";
import { CanAskContext, useCalmReply } from "@/components/assistant/calm/reply-context";

/** The reply's own next steps, one tap each. Shown under the latest reply only: further up they would be stale. */
export const FollowUps = memo(function FollowUps({ followUps }: { followUps: FollowUpList }) {
  const { onAsk, words, language } = useCalmReply();
  const canAsk = useContext(CanAskContext);
  return (
    <div data-ui="" className="calm-next" dir={language === "ar" ? "rtl" : "ltr"}>
      <p className="calm-next-t">{followUps.label || words.goFurther}</p>
      {followUps.items.map((item) => (
        <button
          key={item}
          type="button"
          disabled={!canAsk}
          onClick={() => {
            haptic();
            onAsk(item);
          }}
        >
          <span dir={dominantDirection(item) ?? "auto"}>{item}</span>
          <ChevronRight strokeWidth={2} />
        </button>
      ))}
    </div>
  );
});
