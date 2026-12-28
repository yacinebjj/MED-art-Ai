/**
 * Product feature flags — the single switch for features whose code stays in
 * the repo but whose surface is withdrawn from students.
 *
 * NEXT_PUBLIC_* values are inlined at build time, so the same flag is read
 * identically by middleware, server routes and client components.
 */

/**
 * "Audio to Smart Notes" (app/dashboard/audio-workspace, app/api/lecture-notes/*,
 * components/audio-studio/*, lib/audio/*) — held back for the V2 release.
 * Everything is preserved; with the flag off:
 *  - every nav / Spotlight / dashboard / notification / pricing mention is hidden,
 *  - /dashboard/audio-workspace redirects to /dashboard (middleware + its layout),
 *  - /api/lecture-notes/** answers 404 (middleware), so nothing can be billed.
 * Set NEXT_PUBLIC_FEATURE_AUDIO_SMART_NOTES=true to bring it back.
 */
export const AUDIO_SMART_NOTES_ENABLED = process.env.NEXT_PUBLIC_FEATURE_AUDIO_SMART_NOTES === "true";

export const AUDIO_SMART_NOTES_PAGE = "/dashboard/audio-workspace";
export const AUDIO_SMART_NOTES_API = "/api/lecture-notes";

/**
 * Studio "Infographie / Fiche de Synthèse" (app/api/studio/infographic and
 * its /prompt step, lib/ai/infographic-sheet.ts, InfographicViewer) — live
 * since 2026-11-09 (product order), replacing the Infographie / Mindmap that
 * was shelved on 2026-10-08. On unless switched off: set
 * NEXT_PUBLIC_FEATURE_FICHE_SYNTHESE=false, then redeploy, to withdraw it —
 * the tile disappears from the Studio (desktop grid, mobile cards, command
 * palette, demo) and the landing pages, and every /api/studio/infographic
 * route answers 404 (middleware), so it cannot be triggered or billed.
 */
export const INFOGRAPHIC_ENABLED = process.env.NEXT_PUBLIC_FEATURE_FICHE_SYNTHESE !== "false";

export const INFOGRAPHIC_API = "/api/studio/infographic";

/**
 * Studio "Slides" (app/api/studio/slides and its /images step, lib/slides,
 * components/slides) — a course as an illustrated 16:9 presentation with a
 * free pen. On unless switched off: set NEXT_PUBLIC_FEATURE_SLIDES=false,
 * then redeploy, to withdraw it — the tile disappears from the Studio
 * (desktop grid, mobile cards, command palette, demo) and every
 * /api/studio/slides route answers 404 (middleware), so it cannot be
 * triggered or billed.
 */
export const SLIDES_ENABLED = process.env.NEXT_PUBLIC_FEATURE_SLIDES !== "false";

export const SLIDES_API = "/api/studio/slides";

/**
 * The twenty illustrations of a Studio "Explication Ultra-Détaillée"
 * (app/api/studio/explication/images, lib/explication-pictures). On unless
 * switched off: set NEXT_PUBLIC_FEATURE_EXPLICATION_PICTURES=false, then
 * redeploy, to withdraw them: no picture is ordered, billed nor shown any
 * more, and every Explication is its text alone, exactly as it is saved.
 */
export const EXPLICATION_PICTURES_ENABLED = process.env.NEXT_PUBLIC_FEATURE_EXPLICATION_PICTURES !== "false";

export const EXPLICATION_PICTURES_API = "/api/studio/explication/images";

/**
 * Page and tool guided tours (lib/onboarding/tours.ts) — on unless switched
 * off. Set NEXT_PUBLIC_FEATURE_PAGE_TOURS=false, then redeploy, to withdraw
 * every page / Studio / Lab tour at once: none auto-starts and the "?" guide
 * buttons disappear. The dashboard's first-run tour is not affected.
 */
export const PAGE_TOURS_ENABLED = process.env.NEXT_PUBLIC_FEATURE_PAGE_TOURS !== "false";

/**
 * Micro-tutorial videos — the « ▶ » button next to a « ? » guide button
 * (components/onboarding/HelpVideoButton.tsx, clips in public/help/). On
 * unless switched off: set NEXT_PUBLIC_FEATURE_HELP_VIDEOS=false, then
 * redeploy, to withdraw every « ▶ » button at once. The « ? » guides are not
 * affected. Nothing of it loads with a page: the player and its clip load on
 * the first tap.
 */
export const HELP_VIDEOS_ENABLED = process.env.NEXT_PUBLIC_FEATURE_HELP_VIDEOS !== "false";

/**
 * Hourly spiritual reminder — a Quranic verse or a dhikr in a quiet floating
 * card (components/spiritual/AzkarReminder.tsx, lib/azkar.ts). On unless
 * switched off: set NEXT_PUBLIC_FEATURE_AZKAR=false, then redeploy, to
 * withdraw it everywhere — no card, no Settings entry. Each student can also
 * turn it off for their device in Paramètres › Rappels.
 */
export const AZKAR_ENABLED = process.env.NEXT_PUBLIC_FEATURE_AZKAR !== "false";

/**
 * Mode Tableau — the live animated whiteboard lesson in the Dashboard and
 * Workspace Copilots (components/tableau, app/api/tableau). On unless
 * switched off: set NEXT_PUBLIC_FEATURE_MODE_TABLEAU=false, then redeploy, to
 * withdraw it — the « Mode Tableau » entries of both Copilots turn into a
 * greyed « Bientôt disponible » and every /api/tableau route answers 404, so
 * it cannot be triggered or billed.
 */
export const MODE_TABLEAU_ENABLED = process.env.NEXT_PUBLIC_FEATURE_MODE_TABLEAU !== "false";
