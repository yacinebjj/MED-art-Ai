"use client";

import dynamic from "next/dynamic";

/** Voice mode, for both Copilots: its own chunk, fetched when it opens. */
export const VoiceMode = dynamic(() => import("@/components/assistant/VoiceModeOverlay").then((m) => m.VoiceModeOverlay), { ssr: false });
