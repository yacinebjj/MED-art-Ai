/**
 * Where a refund is sent: the RIP (Algérie Poste or bank account, 20 digits)
 * and the name of its holder, given by the student on their subscription page
 * and copied by the team (/dashboard/admin/refunds). Shared by both screens
 * and the server; no secret here.
 */

import { formatRip } from "@/lib/baridimob";

export const REFUND_RIP_DIGITS = 20;
const HOLDER_MIN = 3;
const HOLDER_MAX = 80;

export interface RefundDetails {
  /** Twenty digits, no space. */
  rip: string;
  holder: string;
}

/** One payment of the student that is being sent back. */
export interface MyRefund {
  id: string;
  amount: number;
  createdAt: string;
  /** Null until the student has said where to send it. */
  details: RefundDetails | null;
}

/** What the student typed, without the spaces, dots and dashes people put between the digits (an Arabic keyboard may give ٠١٢). */
export function ripDigits(typed: string): string {
  return typed.replace(/[\s.\-_/]/g, "").replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));
}

/**
 * The last two digits of an Algérie Poste RIP (007 99999, then the CCP
 * account on ten digits) check the account number. False: a digit was
 * mistyped. Null: another bank, or not a whole RIP, nothing to check with.
 */
export function ccpKeyIsRight(rip: string): boolean | null {
  if (!/^00799999\d{12}$/.test(rip)) return null;
  const account = Number(rip.slice(8, 18));
  return 97 - ((account * 100 + 85) % 97) === Number(rip.slice(18));
}

/** The details ready to be kept, or the sentence that says what to correct. */
export function readRefundDetails(typedRip: unknown, typedHolder: unknown): { details: RefundDetails } | { problem: string } {
  const rip = typeof typedRip === "string" ? ripDigits(typedRip) : "";
  if (!rip) return { problem: "Écris ton RIP : les 20 chiffres de ton compte." };
  if (!/^\d+$/.test(rip)) return { problem: "Un RIP ne contient que des chiffres." };
  if (rip.length !== REFUND_RIP_DIGITS) {
    const gap = REFUND_RIP_DIGITS - rip.length;
    const count = Math.abs(gap);
    return { problem: `Un RIP compte 20 chiffres : il y en a ${count} ${gap > 0 ? "de moins" : "de trop"}.` };
  }
  const holder = typeof typedHolder === "string" ? typedHolder.replace(/\s+/g, " ").trim() : "";
  if (holder.length < HOLDER_MIN || !/\p{L}/u.test(holder)) return { problem: "Écris le nom et le prénom du titulaire du compte." };
  if (holder.length > HOLDER_MAX) return { problem: "Le nom du titulaire est trop long." };
  return { details: { rip, holder } };
}

export { formatRip };
