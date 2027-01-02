import webpush from "web-push";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { isAdminEmail } from "@/lib/admin/access";
import { ensureVapidConfigured, pruneGoneSubscriptions } from "@/lib/push/dispatch";
import { baridiPlanBadge, type BaridiPlanId } from "@/lib/baridimob";

/**
 * Admin alerts — server only.
 *
 * The moment a student sends a BaridiMob receipt, one Web Push goes to every
 * device of every admin account (lib/admin/access.ts: the founder +
 * MEDART_ADMIN_EMAILS). Same VAPID keys, same `profiles.push_subscriptions`
 * as the students' reminders: an admin turns a phone on from the BaridiMob
 * tab of /admin (components/admin/PaymentAlertsCard.tsx). public/sw.js shows
 * `kind: "admin-payment"` with its own tag, kept on screen until opened, and
 * has an open MedArt window play the payment chime (lib/admin-payment-chime.ts).
 * The other alerts take the same road, without the chime: dispatchAdminAlert().
 *
 * Only called after what they tell is saved, in the background
 * (app/api/billing/baridimob/route.ts, lib/support-server.ts): they can never
 * change the student's answer.
 */

interface PushSubscriptionRecord {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface AdminPaymentAlert {
  firstName: string;
  lastName: string;
  plan: BaridiPlanId;
  submissionId?: string;
  test?: boolean;
}

export interface AdminPaymentAlertResult {
  /** Admin devices with a push subscription. */
  devices: number;
  /** Devices the push service accepted the alert for. */
  delivered: number;
}

/** Where a tap on the alert lands: the receipt queue. */
const QUEUE_URL = "/admin?tab=baridimob";
/** Kept by the push service up to a day for a phone that is off or offline. */
const PUSH_OPTIONS = { TTL: 24 * 60 * 60, urgency: "high" as const, timeout: 10_000 };
/** Admin accounts change rarely: looked up at most every 10 minutes per server instance. */
const ADMIN_IDS_TTL_MS = 10 * 60 * 1000;
/** Same page size as the admin console's user listing (lib/admin/data.ts). */
const USERS_PER_PAGE = 1000;
const MAX_USER_PAGES = 20;

let adminIdsMemo: { ids: string[]; at: number } | null = null;

/** The auth ids of every admin account (by e-mail, as /admin itself decides). */
async function adminUserIds(): Promise<string[]> {
  if (adminIdsMemo && Date.now() - adminIdsMemo.at < ADMIN_IDS_TTL_MS) return adminIdsMemo.ids;
  const supabase = getSupabaseAdmin();
  const ids: string[] = [];
  for (let page = 1; page <= MAX_USER_PAGES; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: USERS_PER_PAGE });
    if (error) throw error;
    const users = data?.users ?? [];
    for (const user of users) if (isAdminEmail(user.email)) ids.push(user.id);
    if (users.length < USERS_PER_PAGE) break;
  }
  adminIdsMemo = { ids, at: Date.now() };
  return ids;
}

/** « Amine B. » — the first name and an initial, enough to find the receipt in the queue. */
function shortName(firstName: string, lastName: string): string {
  const initial = lastName.trim().charAt(0).toUpperCase();
  return [firstName.trim(), initial ? `${initial}.` : ""].filter(Boolean).join(" ") || "Un étudiant";
}

function alertPayload(alert: AdminPaymentAlert): string {
  const badge = baridiPlanBadge(alert.plan);
  return JSON.stringify({
    kind: "admin-payment",
    title: alert.test ? "💰 MedArt AI Admin — Test d'alerte paiement" : "💰 MedArt AI Admin — Nouveau paiement",
    body: alert.test
      ? `Exemple : Amine B. · ${badge} — c'est ainsi que chaque reçu BaridiMob s'annoncera.`
      : `${shortName(alert.firstName, alert.lastName)} · ${badge} — reçu BaridiMob à vérifier.`,
    url: QUEUE_URL,
    tag: `medart-admin-payment-${alert.submissionId ?? Date.now()}`,
  });
}

/** `alsoAdminId`: the admin asking for a test, reached even if the account listing fails. */
export function dispatchAdminPaymentAlert(alert: AdminPaymentAlert, alsoAdminId?: string): Promise<AdminPaymentAlertResult> {
  return sendToAdmins(alertPayload(alert), alsoAdminId);
}

/** Anything else worth the team's phone: a plain notification. Another one with the same `tag` takes its place. */
export function dispatchAdminAlert(alert: { title: string; body: string; url: string; tag: string }): Promise<AdminPaymentAlertResult> {
  return sendToAdmins(JSON.stringify(alert));
}

/**
 * Sends an alert to every admin device. Throws only when the server cannot
 * send at all (VAPID keys missing, database unreachable).
 */
async function sendToAdmins(payload: string, alsoAdminId?: string): Promise<AdminPaymentAlertResult> {
  ensureVapidConfigured();
  const ids = new Set<string>(
    await adminUserIds().catch((error) => {
      console.error("[admin-alert] comptes admin introuvables:", error instanceof Error ? error.message : error);
      return [] as string[];
    })
  );
  if (alsoAdminId) ids.add(alsoAdminId);
  if (ids.size === 0) return { devices: 0, delivered: 0 };

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, push_subscriptions")
    .in("id", Array.from(ids))
    .returns<{ id: string; push_subscriptions: PushSubscriptionRecord[] | null }[]>();
  if (error) throw new Error(error.message);

  let devices = 0;
  let delivered = 0;
  await Promise.all(
    (data ?? []).map(async (row) => {
      const subscriptions = Array.isArray(row.push_subscriptions) ? row.push_subscriptions : [];
      if (subscriptions.length === 0) return;
      devices += subscriptions.length;
      const results = await Promise.allSettled(subscriptions.map((subscription) => webpush.sendNotification(subscription, payload, PUSH_OPTIONS)));
      const gone = new Set<string>();
      results.forEach((result, i) => {
        if (result.status === "fulfilled") {
          delivered += 1;
          return;
        }
        const statusCode = (result.reason as { statusCode?: number } | undefined)?.statusCode;
        if (statusCode === 404 || statusCode === 410) gone.add(subscriptions[i].endpoint);
      });
      await pruneGoneSubscriptions(supabase, row.id, gone).catch(() => undefined);
    })
  );
  return { devices, delivered };
}
