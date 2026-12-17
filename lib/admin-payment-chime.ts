/**
 * The MedArt payment chime (public/sounds/medart-paiement.mp3, a double
 * « ka-ching »). Browser only. Played by an open, visible MedArt window when
 * an admin payment alert arrives (public/sw.js → components/pwa/AdminPaymentChime.tsx)
 * and by « Écouter le son » in /admin (components/admin/PaymentAlertsCard.tsx).
 * Nothing here runs on a student's device: the alert only ever reaches admin
 * devices, and the tap-unlock only runs where alerts were turned on.
 */

export const PAYMENT_CHIME_URL = "/sounds/medart-paiement.mp3";
/** What public/sw.js posts to the open windows with each admin payment alert. */
export const ADMIN_PAYMENT_MESSAGE = "medart:admin-payment";
/** "1" on a device where an admin turned payment alerts on. */
const ALERTS_ON_KEY = "medart:admin-payment-alerts";

let chime: HTMLAudioElement | null = null;

function chimeElement(): HTMLAudioElement | null {
  if (typeof window === "undefined" || typeof Audio === "undefined") return null;
  if (!chime) {
    chime = new Audio(PAYMENT_CHIME_URL);
    chime.preload = "auto";
  }
  return chime;
}

export function paymentAlertsOnHere(): boolean {
  try {
    return localStorage.getItem(ALERTS_ON_KEY) === "1";
  } catch {
    return false;
  }
}

export function setPaymentAlertsOnHere(on: boolean): void {
  try {
    if (on) localStorage.setItem(ALERTS_ON_KEY, "1");
    else localStorage.removeItem(ALERTS_ON_KEY);
  } catch {
    /* storage blocked: only the tap-unlock is lost */
  }
}

/**
 * Call from a tap. iPhone only lets a page play a sound on its own once a tap
 * has started that sound: a silent start now makes the later chimes audible.
 */
export function unlockPaymentChime(): void {
  const audio = chimeElement();
  if (!audio || !audio.paused) return;
  audio.muted = true;
  const reset = () => {
    audio.pause();
    audio.currentTime = 0;
    audio.muted = false;
  };
  try {
    const started = audio.play();
    if (started) started.then(reset, () => (audio.muted = false));
    else reset();
  } catch {
    audio.muted = false;
  }
}

/** Plays the chime; false when the browser refused (no tap on this page yet). */
export async function playPaymentChime(): Promise<boolean> {
  const audio = chimeElement();
  if (!audio) return false;
  try {
    audio.muted = false;
    audio.currentTime = 0;
    await audio.play();
    return true;
  } catch {
    return false;
  }
}
