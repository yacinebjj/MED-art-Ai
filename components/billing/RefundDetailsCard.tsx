"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Pencil, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { shownError } from "@/lib/browser-error";
import { REFUND_DELAY_LABEL, formatDZD } from "@/lib/pricing";
import { REFUND_RIP_DIGITS, ccpKeyIsRight, formatRip, readRefundDetails, ripDigits, type MyRefund, type RefundDetails } from "@/lib/refund-details";
import { cn } from "@/lib/utils";

const FIELD =
  "mt-1 h-12 w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 text-base text-white placeholder:text-slate-600 focus:border-amber-300/60 focus:outline-none focus:ring-2 focus:ring-amber-400/25 sm:text-sm";

/**
 * « Où envoyer ton remboursement ? »: the student gives the RIP that receives
 * the money, once for all their refunds still waiting. Shows nothing without
 * one, nor while the database has no place for these details (the team then
 * asks by message, as before).
 */
export function RefundDetailsCard({ className }: { className?: string }) {
  const [refunds, setRefunds] = useState<MyRefund[]>([]);
  const [editing, setEditing] = useState(false);
  const [rip, setRip] = useState("");
  const [holder, setHolder] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The number whose key looked wrong, already pointed out: sent again as it is, it is kept. */
  const [confirmedRip, setConfirmedRip] = useState<string | null>(null);
  const fieldId = useId();

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/billing/refunds", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as { success?: boolean; open?: boolean; refunds?: MyRefund[] } | null;
      if (!res.ok || !data?.success || !data.open || !Array.isArray(data.refunds)) return;
      setRefunds(data.refunds);
      // Another payment is sent back after the account was given: proposed again, not typed again.
      const known = data.refunds.find((refund) => refund.details)?.details;
      if (!known) return;
      setRip((typed) => typed || formatRip(known.rip));
      setHolder((typed) => typed || known.holder);
    } catch {
      // Read again at the next visit: the page already says the refund is on its way.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (refunds.length === 0) return null;

  const total = refunds.reduce((sum, refund) => sum + refund.amount, 0);
  const given = refunds.find((refund) => refund.details)?.details ?? null;
  const complete = refunds.every((refund) => refund.details);
  const digits = ripDigits(rip);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const read = readRefundDetails(rip, holder);
    if ("problem" in read) {
      setError(read.problem);
      return;
    }
    if (ccpKeyIsRight(read.details.rip) === false && confirmedRip !== read.details.rip) {
      setConfirmedRip(read.details.rip);
      setError("Un chiffre semble faux dans ce RIP. Relis-le bien ; s'il est exact, appuie encore.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(read.details),
      });
      const data = (await res.json().catch(() => null)) as { success?: boolean; details?: RefundDetails; error?: string } | null;
      if (!res.ok || !data?.success) throw new Error(data?.error ?? "Ton RIP n'a pas pu être enregistré. Réessaie dans un instant.");
      setRefunds((current) => current.map((refund) => ({ ...refund, details: read.details })));
      setEditing(false);
    } catch (failure) {
      setError(shownError(failure, "Ton RIP n'a pas pu être enregistré. Réessaie dans un instant."));
    } finally {
      setSaving(false);
    }
  }

  function startEditing() {
    setRip(given ? formatRip(given.rip) : "");
    setHolder(given?.holder ?? "");
    setConfirmedRip(null);
    setError(null);
    setEditing(true);
  }

  if (complete && given && !editing) {
    return (
      <section id="remboursement" className={cn("rounded-2xl border border-emerald-400/40 bg-emerald-500/10 p-4 text-sm text-emerald-100 sm:p-5", className)}>
        <p className="flex items-center gap-2 font-bold">
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          Nous savons où envoyer tes {formatDZD(total)}
        </p>
        <dl className="mt-3 space-y-1.5 text-slate-200">
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-slate-400">RIP</dt>
            <dd className="font-mono tabular-nums">{formatRip(given.rip)}</dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-slate-400">Titulaire</dt>
            <dd className="min-w-0 [overflow-wrap:anywhere]">{given.holder}</dd>
          </div>
        </dl>
        <p className="mt-3 text-slate-300">Notre équipe fait le virement à la main, en général sous {REFUND_DELAY_LABEL}.</p>
        <button
          type="button"
          onClick={startEditing}
          className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-xs font-bold text-emerald-200 underline-offset-4 hover:underline"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          Corriger
        </button>
      </section>
    );
  }

  return (
    <section id="remboursement" className={cn("rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4 text-sm text-amber-100 sm:p-5", className)}>
      <p className="flex items-center gap-2 font-bold">
        <Undo2 className="h-5 w-5 shrink-0" aria-hidden="true" />
        Où envoyer tes {formatDZD(total)} ?
      </p>
      <p className="mt-1.5 leading-relaxed text-slate-300">
        {refunds.length > 1 ? `${refunds.length} paiements te sont remboursés` : "Un paiement t'est remboursé"} par virement. Donne-nous le compte qui doit recevoir
        l&apos;argent : le tien, ou celui d&apos;un proche.
      </p>
      <form onSubmit={save} className="mt-3 space-y-3" noValidate>
        <div>
          <label htmlFor={`${fieldId}-rip`} className="text-xs font-bold text-slate-300">
            RIP ({REFUND_RIP_DIGITS} chiffres)
          </label>
          <input
            id={`${fieldId}-rip`}
            value={rip}
            onChange={(event) => setRip(event.target.value.slice(0, 40))}
            inputMode="numeric"
            autoComplete="off"
            placeholder="00799 99900 …"
            aria-describedby={`${fieldId}-count`}
            className={cn(FIELD, "font-mono tabular-nums")}
          />
          <p id={`${fieldId}-count`} className="mt-1 text-[11px] text-slate-400">
            {digits.length === 0
              ? "Tu le trouves dans l'application BaridiMob."
              : digits.length === REFUND_RIP_DIGITS
                ? formatRip(digits)
                : `${digits.length} chiffre${digits.length > 1 ? "s" : ""} sur ${REFUND_RIP_DIGITS}`}
          </p>
        </div>
        <div>
          <label htmlFor={`${fieldId}-holder`} className="text-xs font-bold text-slate-300">
            Nom et prénom du titulaire
          </label>
          <input
            id={`${fieldId}-holder`}
            value={holder}
            onChange={(event) => setHolder(event.target.value.slice(0, 80))}
            autoComplete="name"
            className={FIELD}
          />
        </div>
        {error && (
          <p role="alert" className="flex items-start gap-2 text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" isLoading={saving} className="h-12 bg-amber-300 font-black text-slate-950 hover:bg-amber-200 sm:px-6">
            {confirmedRip !== null && confirmedRip === digits ? "Mon RIP est exact, l'envoyer" : "Envoyer mon RIP"}
          </Button>
          {editing && (
            <Button type="button" variant="outline" onClick={() => setEditing(false)} disabled={saving} className="h-12 border-white/15 text-slate-200">
              Annuler
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}
