"use client";

import { forwardRef, useRef, type ReactNode } from "react";

/**
 * The line at the top of both Copilots: the student's own buttons, and
 * between them the question being read, once its bubble has left the screen.
 * On phones and tablets it floats over the conversation, which fades under
 * it; on a computer it stands above it (.calm-head, app/copilot-calm.css).
 */
export const CalmHeader = forwardRef<
  HTMLDivElement,
  {
    title: string | null;
    leading: ReactNode;
    trailing?: ReactNode;
    /** The Copilot is the whole screen: its header clears the phone's own status bar. */
    fullScreen?: boolean;
  }
>(function CalmHeader({ title, leading, trailing, fullScreen = false }, ref) {
  // The last question keeps its words while it fades out.
  const shown = useRef("");
  if (title) shown.current = title;
  return (
    <div ref={ref} className="calm-head" data-full={fullScreen ? "" : undefined}>
      {leading}
      <div className="calm-head-title">
        <span className="calm-title" dir="auto" data-on={title ? "" : undefined} aria-hidden={!title}>
          {shown.current}
        </span>
      </div>
      {trailing}
    </div>
  );
});
