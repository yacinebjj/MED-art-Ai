"use client";

import { useState, type ReactNode } from "react";

/**
 * What a button opens under itself, gliding (.calm-fold, app/copilot-calm.css).
 * Built as it first opens and kept from then on: a conversation has dozens of
 * them, nearly all closed, and each one weighed on every frame of the page.
 */
export function Fold({
  open,
  dir,
  control = false,
  children,
}: {
  open: boolean;
  dir?: string;
  /** A control, not content: left out of what is copied into a note (data-ui). */
  control?: boolean;
  children: ReactNode;
}) {
  const [built, setBuilt] = useState(open);
  if (open && !built) setBuilt(true);
  return (
    <div data-ui={control ? "" : undefined} dir={dir} className="calm-fold" data-open={open ? "" : undefined}>
      <div>{built && children}</div>
    </div>
  );
}
