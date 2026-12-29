/** Parameters that say where the student is. The others (codes, invitations, searches) are never sent. */
const PLACE_PARAMS = ["course", "tab", "lab", "section", "vue", "jobId", "cardId", "noteId"];

/** An address of the app, reduced to its path and to PLACE_PARAMS. On its own: every page loads it (lib/support-trace.ts), and nothing else of lib/support.ts. */
export function pageOf(address: unknown): string | undefined {
  if (typeof address !== "string" || !address.startsWith("/") || address.startsWith("//")) return undefined;
  let url: URL;
  try {
    url = new URL(address.slice(0, 2000), "https://app.invalid");
  } catch {
    return undefined;
  }
  const kept = PLACE_PARAMS.flatMap((name) => {
    const value = url.searchParams.get(name);
    return value && /^[\w-]{1,48}$/.test(value) ? [`${name}=${value}`] : [];
  });
  return `${url.pathname.replace(/\/{2,}/g, "/").slice(0, 160)}${kept.length ? `?${kept.join("&")}` : ""}`.slice(0, 240);
}
