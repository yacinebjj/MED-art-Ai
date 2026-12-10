import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { isBillingAdmin } from "@/lib/billing-pools";

export const dynamic = "force-dynamic";

/** The older admin desks (codes, refunds) get the same server-side lock as /admin. */
export default async function DashboardAdminLayout({ children }: { children: ReactNode }) {
  const user = await getAuthenticatedUser();
  if (!user || !isBillingAdmin(user)) notFound();
  return children;
}
