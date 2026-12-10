import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/lib/supabase/session-server";
import { isBillingAdmin } from "@/lib/billing-pools";

// Rendered per request, never cached: every visit re-checks the session server-side.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Centre de commandement — MedArt AI",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

/**
 * /admin/** is locked here, on the server, before any admin code reaches the
 * browser: no session → login; signed in but not an admin (lib/admin/access.ts:
 * the founder + MEDART_ADMIN_EMAILS) → a plain 404 that does not reveal the
 * page exists. Session only: the student device limit never applies here.
 * Its data comes only from /api/admin/**, each route guarded the same way.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/admin");
  if (!isBillingAdmin(user)) notFound();
  return <div className="min-h-dvh bg-background text-foreground">{children}</div>;
}
