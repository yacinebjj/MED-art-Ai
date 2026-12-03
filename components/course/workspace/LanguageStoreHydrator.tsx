"use client";

import { useHydrateLanguageStore } from "@/store/useLanguageStore";

/**
 * Mount once (app/dashboard/layout.tsx): applies the persisted AI-content
 * language after hydration. Renders nothing.
 *
 * Its own file on purpose: it used to live in AiLanguageSelect.tsx, so the
 * dashboard layout — every dashboard page — shipped Radix Select (and its
 * scroll lock and collection helpers) up front just to run this hook.
 */
export function LanguageStoreHydrator() {
  useHydrateLanguageStore();
  return null;
}
