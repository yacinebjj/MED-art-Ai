"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Laptop, Loader2, LogOut, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/providers/AuthProvider";
import { useLanguage } from "@/providers/LanguageProvider";
import { detectInAppBrowser, externalBrowserIntent, type InAppBrowser } from "@/lib/in-app-browser";

/** Fired by the global fetch wrapper (components/billing/PaywallProvider.tsx) on any same-origin 401. */
export const AUTH_REJECTED_EVENT = "medart:auth-rejected";

/** A burst of 401s (every startup call of a blocked device) triggers one check, not ten. */
const RECHECK_THROTTLE_MS = 10_000;

interface DeviceRow {
  id: string;
  label: string | null;
  lastSeenAt: string;
  current: boolean;
}

interface DeviceState {
  status: "ok" | "limit";
  /** "in_app": this in-app browser is one too many (they don't take device slots, but they are capped). */
  reason?: "in_app";
  max: number;
  inAppMax?: number;
  cooldownHours: number;
  devices: DeviceRow[];
}

const COPY = {
  fr: {
    locale: "fr-FR",
    inAppTitle: "Ouvre MedArt AI dans ton navigateur",
    inAppText: (max: number) =>
      `Tu as déjà utilisé MedArt AI dans ${max} navigateurs d'applications (Instagram, Facebook, TikTok…) ces derniers jours. Ils ne comptent pas dans tes appareils, mais leur nombre est limité : continue dans ton navigateur habituel — touche ⋯ en haut à droite, puis « Ouvrir dans le navigateur ».`,
    openBrowser: "Ouvrir dans le navigateur",
    signOut: "Se déconnecter",
    title: (max: number) => `Limite de ${max} appareils atteinte`,
    text: (max: number, hours: number) =>
      `Ton compte MedArt est déjà utilisé sur ${max} appareils. Pour continuer ici, remplace l'un d'eux — il sera déconnecté. Tu peux remplacer un appareil une fois toutes les ${hours} h.`,
    device: "Appareil",
    lastSeen: "Dernière activité :",
    replace: "Remplacer",
    network: "Erreur réseau. Vérifie ta connexion puis réessaie.",
    failed: "Impossible de remplacer l'appareil pour le moment. Réessaie dans un instant.",
    refusals: {
      busy: "Trop de requêtes — réessaie dans quelques minutes.",
      cooldown: (hours: number) => `Tu as déjà remplacé un appareil ces dernières ${hours} h. Réessaie plus tard, ou déconnecte-toi depuis l'un de tes appareils.`,
      not_found: "Cet appareil n'est plus enregistré — actualise la page.",
      in_app: "Depuis le navigateur d'une application, tu ne peux pas remplacer un appareil : ouvre MedArt AI dans ton navigateur habituel.",
    },
  },
  en: {
    locale: "en-GB",
    inAppTitle: "Open MedArt AI in your browser",
    inAppText: (max: number) =>
      `You have already used MedArt AI in ${max} in-app browsers (Instagram, Facebook, TikTok…) over the last few days. They don't count as your devices, but their number is limited: carry on in your usual browser — tap ⋯ at the top right, then “Open in browser”.`,
    openBrowser: "Open in browser",
    signOut: "Sign out",
    title: (max: number) => `Limit of ${max} devices reached`,
    text: (max: number, hours: number) =>
      `Your MedArt account is already used on ${max} devices. To continue here, replace one of them — it will be signed out. You can replace one device every ${hours} hours.`,
    device: "Device",
    lastSeen: "Last activity:",
    replace: "Replace",
    network: "Network error. Check your connection, then try again.",
    failed: "The device can't be replaced right now. Try again in a moment.",
    refusals: {
      busy: "Too many requests — try again in a few minutes.",
      cooldown: (hours: number) => `You already replaced a device in the last ${hours} hours. Try again later, or sign out from one of your devices.`,
      not_found: "This device is no longer registered — refresh the page.",
      in_app: "From an app's own browser you can't replace a device: open MedArt AI in your usual browser.",
    },
  },
};

function formatLastSeen(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(locale, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

function isPhone(label: string | null): boolean {
  return /iPhone|Android|iPad/.test(label ?? "");
}

/**
 * Device-limit screen (lib/devices.ts). Checks this device once the user
 * is known, and again whenever an API call is rejected with 401. While the
 * account already has its maximum of OTHER devices, it covers the app with
 * the list of those devices: replace one of them, or sign out.
 */
export function DeviceGuard() {
  const { user, signOut } = useAuth();
  const T = COPY[useLanguage().language];
  const [state, setState] = useState<DeviceState | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inApp, setInApp] = useState<InAppBrowser | null>(null);

  useEffect(() => {
    setInApp(detectInAppBrowser(navigator.userAgent));
  }, []);
  const lastCheckRef = useRef(0);

  const check = useCallback(async () => {
    lastCheckRef.current = Date.now();
    try {
      const res = await fetch("/api/devices", { cache: "no-store" });
      if (!res.ok) return;
      setState((await res.json()) as DeviceState);
    } catch {
      // Network hiccup: keep whatever was shown; the next 401 re-checks.
    }
  }, []);

  useEffect(() => {
    if (!user?.id) {
      setState(null);
      return;
    }
    void check();
    function handleRejected() {
      if (Date.now() - lastCheckRef.current > RECHECK_THROTTLE_MS) void check();
    }
    window.addEventListener(AUTH_REJECTED_EVENT, handleRejected);
    return () => window.removeEventListener(AUTH_REJECTED_EVENT, handleRejected);
  }, [user?.id, check]);

  function refusal(code: string | undefined): string {
    if (code === "cooldown") return T.refusals.cooldown(state?.cooldownHours ?? 6);
    return code === "busy" || code === "not_found" || code === "in_app" ? T.refusals[code] : T.failed;
  }

  async function replace(deviceId: string) {
    setBusyId(deviceId);
    setError(null);
    try {
      const res = await fetch("/api/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "replace", deviceId }),
      });
      const body = (await res.json().catch(() => ({}))) as { success?: boolean; code?: string };
      if (!res.ok || !body.success) {
        setError(refusal(body.code));
        return;
      }
      // Every request this device made while blocked failed: start clean.
      window.location.reload();
    } catch {
      setError(T.network);
    } finally {
      setBusyId(null);
    }
  }

  if (!user || state?.status !== "limit") return null;

  if (state.reason === "in_app") {
    // In-app browsers never take one of the student's device slots, but only a few of them are allowed.
    return (
      <div role="dialog" aria-modal="true" aria-labelledby="device-limit-title" className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4 animate-in fade-in-0 duration-300">
        <div className="motion-swap w-full max-w-md rounded-3xl border border-border bg-background p-5 shadow-2xl sm:p-6">
          <h2 id="device-limit-title" className="text-lg font-bold text-foreground">
            {T.inAppTitle}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">{T.inAppText(state.inAppMax ?? 2)}</p>
          {inApp?.canOpenExternally && (
            <Button className="mt-4 w-full" onClick={() => (window.location.href = externalBrowserIntent(window.location.href))}>
              {T.openBrowser}
            </Button>
          )}
          <Button variant="ghost" className="mt-2 w-full" onClick={() => void signOut()}>
            <LogOut className="mr-2 h-4 w-4" />
            {T.signOut}
          </Button>
        </div>
      </div>
    );
  }

  const others = state.devices.filter((device) => !device.current);

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="device-limit-title" className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4 animate-in fade-in-0 duration-300">
      <div className="motion-swap w-full max-w-md rounded-3xl border border-border bg-background p-5 shadow-2xl sm:p-6">
        <h2 id="device-limit-title" className="text-lg font-bold text-foreground">
          {T.title(state.max)}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">{T.text(state.max, state.cooldownHours)}</p>

        <ul className="mt-4 space-y-2">
          {others.map((device) => {
            const Icon = isPhone(device.label) ? Smartphone : Laptop;
            return (
              <li key={device.id} className="flex items-center gap-3 rounded-2xl border border-border p-3">
                <Icon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{device.label ?? T.device}</p>
                  <p className="text-xs text-muted-foreground">{T.lastSeen} {formatLastSeen(device.lastSeenAt, T.locale)}</p>
                </div>
                <Button size="sm" variant="outline" disabled={busyId !== null} onClick={() => replace(device.id)}>
                  {busyId === device.id ? <Loader2 className="h-4 w-4 animate-spin" /> : T.replace}
                </Button>
              </li>
            );
          })}
        </ul>

        {error ? (
          <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}

        <Button variant="ghost" className="mt-4 w-full" onClick={() => void signOut()}>
          <LogOut className="mr-2 h-4 w-4" />
          {T.signOut}
        </Button>
      </div>
    </div>
  );
}
