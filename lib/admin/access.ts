/**
 * Who is a platform admin — the single source of truth behind isBillingAdmin()
 * (lib/billing-pools.ts), and through it /admin, every /api/admin/** route,
 * the codes and refunds desks, and the isAdmin flag /api/subscription sends to
 * the navigation (« Admin » entry in the sidebar and the bottom bar).
 *
 * Server code only: never import this file from a client component, or the
 * list would ship in the browser bundle. The browser only ever receives the
 * resulting boolean.
 *
 * Admins = the founder's account below + every address in MEDART_ADMIN_EMAILS
 * (commas, semicolons, spaces or new lines between them; surrounding quotes
 * ignored), compared trimmed and lower-cased. No other condition: a Supabase
 * session for an address already proves it (sign-in is refused to an
 * unconfirmed address, and an address that has an account can't be claimed by
 * a second one).
 */
const OWNER_ADMIN_EMAILS: readonly string[] = ["ydrouche506@gmail.com"];

function normalizeEmail(value: string | null | undefined): string {
  return (value ?? "")
    .trim()
    .replace(/^["'<]+|["'>]+$/g, "")
    .trim()
    .toLowerCase();
}

let memo: { raw: string; emails: ReadonlySet<string> } | null = null;

function adminEmails(): ReadonlySet<string> {
  const raw = process.env.MEDART_ADMIN_EMAILS ?? "";
  if (memo && memo.raw === raw) return memo.emails;
  const emails = new Set<string>(OWNER_ADMIN_EMAILS.map(normalizeEmail));
  for (const part of raw.split(/[\s,;]+/)) {
    const email = normalizeEmail(part);
    if (email) emails.add(email);
  }
  memo = { raw, emails };
  return emails;
}

export function isAdminEmail(email: string | null | undefined): boolean {
  const normalized = normalizeEmail(email);
  return normalized.length > 0 && adminEmails().has(normalized);
}
