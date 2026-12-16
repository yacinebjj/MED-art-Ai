import { GEMINI_MODELS_URL, geminiApiKey } from "@/lib/ai/tableau/gemini-stream";
import { formatDZD } from "@/lib/pricing";
import {
  BARIDIMOB_PLAN_IDS,
  BARIDIMOB_RIP,
  baridiPlanAmount,
  baridiPlanLabel,
  formatRip,
  normalizeReference,
  ripVerdict,
  type BaridiPlanId,
  type BaridiReceiptRead,
  type ReceiptFlag,
} from "@/lib/baridimob";

/**
 * Reads what a BaridiMob receipt says — destination RIP, amount, date,
 * reference, success — so the admin sees at once a receipt paid to another
 * account, for less than the plan, or from an old transfer (server only).
 *
 * Frugal by design: ONE call per receipt, on the free route the Copilot
 * already uses for images (geminiApiKey; gemini-3.5-flash-lite with minimal
 * thinking, gemini-3.8-flash only if the first fails), about 1.3k tokens.
 * It runs after the upload has answered (waitUntil in
 * lib/baridimob-server.ts) and the result is stored with the receipt: the
 * admin console never calls a model, except when the admin clicks « Relire ».
 * BARIDIMOB_AUTO_READ=off turns it off (the metadata check still runs).
 */

const READ_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"] as const;
const MODEL_TIMEOUT_MS = 10_000;
/** The whole reading, both models included, stays well inside the routes' 30 s. */
const READ_BUDGET_MS = 18_000;
const DAY_MS = 24 * 60 * 60 * 1000;

const PROMPT = `This image should be an Algérie Poste BaridiMob (or CCP) money-transfer receipt / confirmation screen. Read ONLY what is printed; never guess.
Answer with one JSON object:
{"is_transfer_receipt": boolean, "success": boolean|null, "beneficiary_rip": string|null, "amount_da": number|null, "date": string|null, "reference": string|null}
- is_transfer_receipt: true if it is a receipt or confirmation of a money transfer.
- success: true if it says the transfer succeeded, false if failed, cancelled or pending, null if not stated.
- beneficiary_rip: the RIP or account number of the BENEFICIARY (the account that receives the money, never the sender), exactly as printed with its digits and any hidden characters; null if absent.
- amount_da: the amount transferred in Algerian dinars, fees excluded, as a number; null if absent.
- date: the transfer date as YYYY-MM-DD; null if absent.
- reference: the transaction / operation reference number; null if absent.`;

/** Flash-Lite refuses a thinking budget (400): its lowest level instead. Flash: thinking off. */
function thinkingConfig(model: string): { thinkingLevel: "minimal" } | { thinkingBudget: number } {
  return model.includes("flash-lite") ? { thinkingLevel: "minimal" } : { thinkingBudget: 0 };
}

export function autoReadEnabled(): boolean {
  return (process.env.BARIDIMOB_AUTO_READ ?? "").trim().toLowerCase() !== "off" && Boolean(geminiApiKey());
}

type CallResult = { ok: true; text: string } | { ok: false; reason: string };

async function callModel(model: string, key: string, data: string, mime: string, timeoutMs: number): Promise<CallResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${GEMINI_MODELS_URL}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ inlineData: { mimeType: mime, data } }, { text: PROMPT }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 300, responseMimeType: "application/json", thinkingConfig: thinkingConfig(model) },
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error(`[baridimob:read] ${model} HTTP ${response.status}:`, detail.replace(/\s+/g, " ").slice(0, 200));
      return { ok: false, reason: response.status === 429 ? "quota" : `http_${response.status}` };
    }
    const json = (await response.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
    const parts = json.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .filter((part) => part.thought !== true)
      .map((part) => part.text ?? "")
      .join("");
    return text.trim() ? { ok: true, text } : { ok: false, reason: "empty" };
  } catch {
    return { ok: false, reason: controller.signal.aborted ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
  }
}

function amountOf(value: unknown): number | null {
  let amount: number | null = null;
  if (typeof value === "number") amount = value;
  else if (typeof value === "string") {
    // « 1 600,00 DA », « 1.600 », « 800 » — only a final 1-2 digit group after a separator is decimal.
    const compact = value.replace(/[\s  ]/g, "").replace(/^[^\d]+|[^\d]+$/g, "");
    const decimal = /[.,](\d{1,2})$/.exec(compact);
    const whole = (decimal ? compact.slice(0, decimal.index) : compact).replace(/\D/g, "");
    amount = whole ? Number(whole) + (decimal ? Number(`0.${decimal[1]}`) : 0) : null;
  }
  return amount !== null && Number.isFinite(amount) && amount > 0 && amount < 10_000_000 ? Math.round(amount) : null;
}

function dateOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const at = new Date(Date.UTC(year, month - 1, day));
  if (at.getUTCFullYear() !== year || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day || year < 2015) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/** The model's JSON (tolerant of a fence or a sentence around it); null when it is not the expected object. */
export function parseReceiptRead(text: string): Omit<BaridiReceiptRead, "status" | "at" | "model"> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const bool = (value: unknown) => (typeof value === "boolean" ? value : null);
  const rip = typeof raw.beneficiary_rip === "string" && raw.beneficiary_rip.trim() ? raw.beneficiary_rip.trim().slice(0, 48) : null;
  const reference = typeof raw.reference === "number" ? String(raw.reference) : raw.reference;
  return {
    receipt: bool(raw.is_transfer_receipt),
    success: bool(raw.success),
    rip,
    amount: amountOf(raw.amount_da),
    date: dateOf(raw.date),
    reference: normalizeReference(typeof reference === "string" ? reference.slice(0, 120) : null),
  };
}

/** One reading of the receipt's own bytes (never a picture the browser could swap). Never throws. */
export async function readReceiptImage(bytes: Uint8Array, mime: string): Promise<BaridiReceiptRead> {
  const at = new Date().toISOString();
  const key = geminiApiKey();
  if (!key || !autoReadEnabled()) return { status: "off", at };
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
  const deadline = Date.now() + READ_BUDGET_MS;
  let reason = "unknown";
  for (let i = 0; i < READ_MODELS.length; i += 1) {
    const left = deadline - Date.now();
    if (left < 3000) break;
    const model = READ_MODELS[i];
    const result = await callModel(model, key, data, mime, Math.min(MODEL_TIMEOUT_MS, left));
    if (result.ok) {
      const parsed = parseReceiptRead(result.text);
      if (parsed) return { status: "done", at, model, ...parsed };
      reason = "unreadable";
    } else {
      reason = result.reason;
    }
  }
  return { status: "failed", at, error: reason };
}

function planForAmount(amount: number): BaridiPlanId | null {
  for (let i = 0; i < BARIDIMOB_PLAN_IDS.length; i += 1) {
    if (baridiPlanAmount(BARIDIMOB_PLAN_IDS[i]) === amount) return BARIDIMOB_PLAN_IDS[i];
  }
  return null;
}

/** « 16 déc. 2026 » from YYYY-MM-DD. */
function shortDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(Date.UTC(year, month - 1, day));
}

/**
 * Findings of a reading, worded for the admin. Codes start with « read_ » so a
 * new reading (« Relire ») replaces them without touching the upload's own
 * findings. Only what the receipt clearly shows turns red.
 */
export function readFlags(read: BaridiReceiptRead, plan: BaridiPlanId, typedReference: string | null, now = Date.now()): ReceiptFlag[] {
  if (read.status !== "done") return [];
  const flags: ReceiptFlag[] = [];
  if (read.receipt === false) {
    flags.push({ code: "read_not_receipt", level: "danger", label: "L'image ne ressemble pas à un reçu de virement BaridiMob / CCP." });
  }
  if (read.success === false) {
    flags.push({ code: "read_failed_transfer", level: "danger", label: "Le reçu indique une opération échouée, annulée ou en attente." });
  }
  const verdict = ripVerdict(read.rip);
  if (verdict === "mismatch") {
    flags.push({ code: "read_rip_mismatch", level: "danger", label: `RIP destinataire différent du RIP officiel : lu « ${read.rip} », attendu ${formatRip(BARIDIMOB_RIP)}.` });
  } else if (verdict === "unclear" && read.receipt !== false) {
    flags.push({
      code: "read_rip_unclear",
      level: "warning",
      label: read.rip ? `RIP destinataire incomplet sur le reçu (« ${read.rip} ») : vérifier à l'œil.` : "RIP destinataire non lisible sur le reçu : vérifier à l'œil.",
    });
  }
  const expected = baridiPlanAmount(plan);
  if (typeof read.amount === "number") {
    if (read.amount < expected) {
      flags.push({ code: "read_amount_low", level: "danger", label: `Montant lu ${formatDZD(read.amount)}, moins que les ${formatDZD(expected)} de « ${baridiPlanLabel(plan)} ».` });
    } else if (read.amount > expected) {
      const other = planForAmount(read.amount);
      flags.push({
        code: "read_amount_other",
        level: "warning",
        label: other
          ? `Montant lu ${formatDZD(read.amount)} : c'est le prix de « ${baridiPlanLabel(other)} » (l'étudiant a choisi « ${baridiPlanLabel(plan)} »).`
          : `Montant lu ${formatDZD(read.amount)}, plus que les ${formatDZD(expected)} attendus.`,
      });
    }
  }
  if (read.date) {
    const paidAt = Date.parse(`${read.date}T12:00:00+01:00`);
    if (now - paidAt > 30 * DAY_MS) flags.push({ code: "read_old", level: "warning", label: `Virement daté du ${shortDate(read.date)}, il y a plus de 30 jours.` });
    else if (paidAt - now > 2 * DAY_MS) flags.push({ code: "read_future", level: "warning", label: `Virement daté dans le futur (${shortDate(read.date)}).` });
  }
  if (typedReference && read.reference && read.reference !== typedReference) {
    flags.push({ code: "read_reference_mismatch", level: "warning", label: `Référence saisie ${typedReference} ≠ référence lue sur le reçu ${read.reference}.` });
  }
  return flags;
}
