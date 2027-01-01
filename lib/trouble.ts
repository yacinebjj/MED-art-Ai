import type { Incident } from "@/lib/military/report";

/**
 * What a browser says by itself when a page of the app breaks
 * (lib/trouble-report.ts), as the server reads it (app/api/trouble/route.ts):
 * which page, what kind of error, where in our own files, which version.
 *
 * Each of these has to be one of the app's own words. Neither a course, nor a
 * name, nor the text of an error can reach the team's registry, even written
 * by hand by someone who found the route.
 */

/** The folders of app/, as an address and the files of a build write them. tests/reliability/trouble.test.ts holds the list to the folders. */
const PLACES = new Set(
  (
    "account activation activation-codes admin analyze-reference announcement announcements api assistant atlas attempt attempts audio-workspace auth avatar baridimob batch " +
    "billing billing-pools callback card case-simulator chargily chat checkout clinical-connections clock code codes conditions confidentialite contact course-mastery course-picker " +
    "courseId courses cron curriculum dashboard dashboard-assistant delete demo devices dispatch dispatch-self drive due emails exam explication-abandon explication-finalize " +
    "explication-part explication-start explication-stitch file files finalize finalize-ocr flashcards focus forgot-password form-post free-med-image generate global-summary groups " +
    "health highlights id images import infographic insights invoices jobs join lab-history leave lecture-notes live login matrix media medical-image memberId members " +
    "mentions-legales messageId messages military mindmap mine module module-synthesis moduleId modules notes observation organize overview pass payment-alerts payments pin plan " +
    "plans podcast pool pools presentation pricing process profile prompt push question quota radar ratings reactions read reconcile redeem refunds register relay run search " +
    "settings shell sign slides specialties srs stats status students studio study study-kit study-planner subscribe subscription suggest-subtasks summarize support tableau taskId " +
    "tasks todo topic transcribe transcribe-chunk trouble unsubscribe update-password upload upload-url url user-sync view vocal vocal-print vote webhook welcome workspace years"
  ).split(" ")
);

/** « /dashboard/module/41/exam?course=7 » → « /dashboard/module/[id]/exam ». */
export function placeOf(address: unknown): string | null {
  if (typeof address !== "string" || !address.startsWith("/")) return null;
  const parts = address.split(/[?#]/)[0].split("/").filter(Boolean).slice(0, 8);
  return `/${parts.map((part) => (PLACES.has(part) ? part : "[id]")).join("/")}`.slice(0, 160);
}

const SHARED_FILES = /^(?:\d{1,5}|[0-9a-f]{8}|main|main-app|framework|webpack|socle|socle-lib|cockpit|cockpit-lib)$/;
const PAGE_FILES = /^(?:page|layout|template|loading|error|global-error|not-found)$/;

/** « app/dashboard/module/%5Bid%5D/page-155a59bbd36b2a06.js » → « app/dashboard/module/id/page »: the name a build gives, without its fingerprint. */
function fileOf(address: unknown): string | undefined {
  if (typeof address !== "string" || address.length > 200) return undefined;
  let name: string;
  try {
    name = decodeURIComponent(address);
  } catch {
    return undefined;
  }
  name = name
    .replace(/\.js$/, "")
    .replace(/[-.][0-9a-f]{16}$/, "")
    .replace(/[()[\]]/g, "");
  const folders = name.split("/");
  const last = folders.pop() ?? "";
  if (folders.length === 0) return SHARED_FILES.test(last) ? last : undefined;
  return folders[0] === "app" && folders.slice(1).every((folder) => PLACES.has(folder)) && PAGE_FILES.test(last) ? name.slice(0, 48) : undefined;
}

/** What a browser calls its errors. Any other name is « ERROR ». */
const KINDS = new Set(
  (
    "TYPE_ERROR REFERENCE_ERROR RANGE_ERROR SYNTAX_ERROR INTERNAL_ERROR NOT_FOUND_ERROR HIERARCHY_REQUEST_ERROR INVALID_STATE_ERROR INVALID_ACCESS_ERROR " +
    "INVALID_CHARACTER_ERROR NOT_SUPPORTED_ERROR SECURITY_ERROR QUOTA_EXCEEDED_ERROR DATA_CLONE_ERROR ENCODING_ERROR NOT_READABLE_ERROR OPERATION_ERROR UNKNOWN_ERROR"
  ).split(" ")
);

/** « TypeError » → « TYPE_ERROR »; « React310 », « Http500 » keep their number. */
function codeOf(kind: unknown): string {
  const code = typeof kind === "string" ? kind.replace(/([a-z])(?=[A-Z0-9])/g, "$1_").toUpperCase() : "";
  return KINDS.has(code) || /^(?:REACT_\d{1,3}|HTTP_5\d\d)$/.test(code) ? code : "ERROR";
}

/** In this order: Android also says Linux, and an iPhone says Mac. */
const SYSTEMS = [["ios", /iPhone|iPad|iPod/], ["android", /Android/], ["windows", /Windows/], ["mac", /Mac OS X/], ["linux", /Linux|CrOS/]] as const;

/** « android chrome 120 »: which devices a problem comes from, and no more. */
export function browserOf(agent: string): string {
  const system = SYSTEMS.find(([, pattern]) => pattern.test(agent))?.[0] ?? "other";
  const [, name, version] = /(Chrome|CriOS|Firefox|FxiOS)\/(\d{1,3})/.exec(agent) ?? /(Version)\/(\d{1,3})/.exec(agent) ?? [];
  const browser = name === "Version" ? "safari" : /^C/.test(name ?? "") ? "chrome" : name ? "firefox" : "browser";
  return [system, browser, version].filter(Boolean).join(" ");
}

const matching = (value: unknown, pattern: RegExp): string | undefined => (typeof value === "string" && pattern.test(value) ? value : undefined);

/** One sentence per situation: the registry never receives one written elsewhere. */
function situationOf(said: Record<string, unknown>): Pick<Incident, "title" | "code" | "phone"> {
  if (said.api !== undefined) return { title: "The server failed to answer a page of the app", code: codeOf(said.kind) };
  if (said.digest !== undefined) return { title: "The server failed to build a page", code: "SERVER_RENDER" };
  if (said.kind === "FileMissing") return { title: "A file of the app is missing on the server, the page cannot open", code: "FILE_MISSING" };
  if (said.kind === "NotStarted") return { title: "The app did not start in a student's browser", code: "NOT_STARTED" };
  if (said.blocked === true) return { title: "A page stopped on an error screen", code: codeOf(said.kind) };
  // Nobody was stopped: written down, and never worth a ring.
  return { title: "An error went by, the page goes on", code: codeOf(said.kind), phone: false };
}

/** What reached the server, as an incident of the post SLD-SCREEN; null when it is not one. */
export function incidentOf(said: unknown, agent: string): Incident | null {
  if (!said || typeof said !== "object" || Array.isArray(said)) return null;
  const { page: at, api, file, position, digest, release } = said as Record<string, unknown>;
  const page = placeOf(at);
  const route = api === undefined ? page : placeOf(api);
  if (!page || !route) return null;
  const where = fileOf(file);
  const line = matching(position, /^\d{1,6}:\d{1,7}$/);
  const reference = matching(digest, /^\d{1,12}$/);
  return {
    severity: "warning",
    route,
    ...situationOf(said as Record<string, unknown>),
    facts: { browser: browserOf(agent), page: api === undefined ? undefined : page.replace(/[[\]]/g, "") },
    variant: reference ?? (where && (line ? `${where}:${line}` : where)),
    commit: matching(release, /^[0-9a-f]{7,40}$/),
  };
}
