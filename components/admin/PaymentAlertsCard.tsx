"use client";

import { useCallback, useEffect, useState } from "react";
import { BellOff, BellRing, Download, Send, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Chip, Panel, Spinner, buttonClass } from "@/components/admin/ui";
import { getPushStatus, subscribeToPush, unsubscribeFromPush, type PushSupportStatus } from "@/lib/push/subscribe";
import { PAYMENT_CHIME_URL, playPaymentChime, setPaymentAlertsOnHere, unlockPaymentChime } from "@/lib/admin-payment-chime";

/**
 * The team's alerts (BaridiMob tab of /admin): turns this device's
 * notifications on for the admin account, sends a test alert to every admin
 * device (app/api/admin/payment-alerts) and previews the payment chime.
 * Each receipt a student sends then rings every admin device
 * (lib/push/admin-alerts.ts), and so do a medical error they report
 * (lib/support-server.ts), a serious incident and the mark of the day's limit
 * (lib/military/report.ts).
 */

const STATUS_CHIP: Record<PushSupportStatus, { label: string; className: string }> = {
  subscribed: { label: "Activées ici", className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  "not-subscribed": { label: "Désactivées ici", className: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300" },
  denied: { label: "Bloquées", className: "bg-rose-500/10 text-rose-700 dark:text-rose-300" },
  unsupported: { label: "Indisponibles", className: "bg-amber-500/10 text-amber-700 dark:text-amber-300" },
};

type Note = { tone: "ok" | "error"; text: string };

export function PaymentAlertsCard() {
  const [status, setStatus] = useState<PushSupportStatus | null>(null);
  const [busy, setBusy] = useState<"enable" | "test" | "disable" | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [iphoneInBrowser, setIphoneInBrowser] = useState(false);

  const refresh = useCallback(async () => {
    const next = await getPushStatus().catch((): PushSupportStatus => "unsupported");
    setStatus(next);
    // Already subscribed (e.g. for reminders): the alerts reach this device too, so its chime is armed.
    if (next === "subscribed") setPaymentAlertsOnHere(true);
  }, []);

  useEffect(() => {
    void refresh();
    const ua = navigator.userAgent;
    const iphone = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    setIphoneInBrowser(iphone && !standalone);
  }, [refresh]);

  const enable = async () => {
    unlockPaymentChime();
    setBusy("enable");
    setNote(null);
    const result = await subscribeToPush();
    if (result.success) setPaymentAlertsOnHere(true);
    await refresh();
    setBusy(null);
    setNote(result.success ? { tone: "ok", text: "Alertes activées sur cet appareil — envoie une alerte test pour vérifier." } : { tone: "error", text: result.error ?? "Activation impossible." });
  };

  const sendTest = async () => {
    unlockPaymentChime();
    setBusy("test");
    setNote(null);
    try {
      const res = await fetch("/api/admin/payment-alerts", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string; devices?: number; delivered?: number };
      if (!res.ok || !body.success) throw new Error(body.error ?? `Erreur ${res.status}`);
      const devices = body.devices ?? 0;
      setNote(
        devices > 0
          ? { tone: "ok", text: `Alerte test envoyée (${body.delivered ?? 0}/${devices} appareil${devices > 1 ? "s" : ""} admin) — elle arrive dans quelques secondes.` }
          : { tone: "error", text: "Aucun appareil admin abonné : active d'abord les alertes sur ce téléphone." }
      );
    } catch (error) {
      setNote({ tone: "error", text: error instanceof Error ? error.message : "Envoi impossible." });
    } finally {
      setBusy(null);
    }
  };

  const disable = async () => {
    if (!window.confirm("Couper les notifications MedArt sur cet appareil ? (alertes de l'équipe et rappels)")) return;
    setBusy("disable");
    setNote(null);
    const result = await unsubscribeFromPush();
    if (result.success) setPaymentAlertsOnHere(false);
    await refresh();
    setBusy(null);
    setNote(result.success ? { tone: "ok", text: "Alertes coupées sur cet appareil." } : { tone: "error", text: result.error ?? "Désactivation impossible." });
  };

  const preview = async () => {
    if (!(await playPaymentChime())) setNote({ tone: "error", text: "Le navigateur a bloqué le son : touche la page puis réessaie." });
  };

  const chip = status ? STATUS_CHIP[status] : null;

  return (
    <Panel
      title={
        <span className="inline-flex items-center gap-2">
          <BellRing className="h-4 w-4 text-primary-600 dark:text-primary-300" aria-hidden />
          Alertes sur ton téléphone
        </span>
      }
      action={chip ? <Chip className={chip.className}>{chip.label}</Chip> : <Spinner />}
    >
      <p className="text-sm text-muted-foreground">
        Chaque reçu BaridiMob envoyé par un étudiant déclenche une notification « 💰 MedArt AI Admin — Nouveau paiement » sur tes appareils admin, avec le son MedArt quand l&apos;app est ouverte.
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        Te préviennent aussi, sans le son MedArt : une panne grave (paiement sans accès, pages ou générations en échec chez plusieurs étudiants), une erreur médicale signalée par un étudiant, et le moment où 80 % de la limite du jour est utilisée.
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        {status === "subscribed" ? (
          <>
            <button type="button" className={buttonClass.primary} onClick={sendTest} disabled={busy !== null}>
              {busy === "test" ? <Spinner /> : <Send className="h-4 w-4" aria-hidden />}
              Envoyer une alerte test
            </button>
            <button type="button" className={buttonClass.ghost} onClick={disable} disabled={busy !== null}>
              {busy === "disable" ? <Spinner /> : <BellOff className="h-4 w-4" aria-hidden />}
              Désactiver ici
            </button>
          </>
        ) : (
          <button type="button" className={buttonClass.primary} onClick={enable} disabled={busy !== null || status === null || status === "unsupported" || status === "denied"}>
            {busy === "enable" ? <Spinner /> : <BellRing className="h-4 w-4" aria-hidden />}
            Activer sur cet appareil
          </button>
        )}
        <button type="button" className={buttonClass.ghost} onClick={preview}>
          <Volume2 className="h-4 w-4" aria-hidden />
          Écouter le son
        </button>
      </div>

      {note && (
        <p role="status" className={cn("mt-3 rounded-xl px-3 py-2 text-xs", note.tone === "ok" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-rose-500/10 text-rose-700 dark:text-rose-300")}>
          {note.text}
        </p>
      )}
      {status === "denied" && <p className="mt-3 text-xs text-rose-700 dark:text-rose-300">Notifications bloquées pour MedArt : autorise-les dans les réglages du navigateur ou du téléphone, puis recharge la page.</p>}
      {status === "unsupported" && (
        <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">
          {iphoneInBrowser
            ? "Sur iPhone : Safari › Partager › « Sur l'écran d'accueil », puis ouvre MedArt depuis cette icône et reviens ici (iOS 16.4 ou plus)."
            : "Ce navigateur ne gère pas les notifications push : utilise Chrome (Android/PC) ou MedArt installé sur l'écran d'accueil (iPhone)."}
        </p>
      )}

      <details className="mt-3 text-xs text-muted-foreground">
        <summary className="cursor-pointer font-medium text-foreground">Son personnalisé et limites</summary>
        <ul className="mt-2 list-disc space-y-1.5 pl-4">
          <li>
            <strong className="text-foreground">Android</strong> : pour reconnaître un paiement même app fermée,{" "}
            <a href={PAYMENT_CHIME_URL} download="MedArt-Paiement.mp3" className="inline-flex items-center gap-1 font-medium text-primary-600 underline underline-offset-2 dark:text-primary-300">
              <Download className="h-3 w-3" aria-hidden />
              télécharge le son MedArt Paiement
            </a>{" "}
            puis choisis-le dans Paramètres › Applications › MedArt AI (ou Chrome) › Notifications › Son.
          </li>
          <li>
            <strong className="text-foreground">iPhone</strong> : app fermée, iOS joue toujours son son de notification standard — Apple n&apos;autorise pas de son personnalisé pour les notifications web. Le titre « 💰 MedArt AI Admin » reste reconnaissable.
          </li>
          <li>App ouverte et à l&apos;écran : le son MedArt joue sur tous les appareils.</li>
        </ul>
      </details>
    </Panel>
  );
}
