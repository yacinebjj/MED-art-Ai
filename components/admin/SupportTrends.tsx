"use client";

import type { ReactNode } from "react";
import { Star } from "lucide-react";
import { fmtNumber } from "@/components/admin/ui";
import { CATEGORY_LOOK } from "@/components/support/SupportFields";
import { SUPPORT_CATEGORIES, type SupportCategory, type SupportOverview } from "@/lib/support";
import { categoryName, topicName } from "@/lib/translations/support";
import { cn } from "@/lib/utils";

/** What the messages say together, for the tab « Support & Avis » (components/admin/SupportTab.tsx). Every line opens the messages behind it. */

export const opinionsIn = ({ stars }: SupportOverview): number => stars.reduce((sum, n) => sum + n, 0);

/** « 4,3 », over the last 30 days; null without any opinion. */
export function averageRating(overview: SupportOverview): string | null {
  const count = opinionsIn(overview);
  if (count === 0) return null;
  return (overview.stars.reduce((sum, n, index) => sum + n * (index + 1), 0) / count).toFixed(1).replace(".", ",");
}

function delay(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} min`;
  const hours = minutes / 60;
  if (hours < 48) return `${Math.floor(hours)} h${minutes % 60 >= 10 && hours < 10 ? ` ${Math.floor(minutes % 60)}` : ""}`;
  return `${Math.round(hours / 24)} jours`;
}

function Figure({ label, value, detail }: { label: string; value: ReactNode; detail: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-muted/50 px-3.5 py-3">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 flex items-center gap-1.5 text-xl font-semibold tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

/** The bar is the share of `total`: two lines out of the same list compare at a glance. */
function Line({ name, count, total, bar, title, onClick }: { name: ReactNode; count: number; total: number; bar: string; title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={count === 0}
      aria-label={title}
      className="group flex min-h-[40px] w-full items-center gap-3 rounded-lg px-2 text-left text-sm transition-colors enabled:hover:bg-muted disabled:opacity-60 sm:min-h-[34px]"
    >
      {name}
      <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted group-hover:group-enabled:bg-background" aria-hidden>
        <span className={cn("block h-full rounded-full", bar)} style={{ width: `${total > 0 ? (count / total) * 100 : 0}%` }} />
      </span>
      <span className="w-8 shrink-0 text-right text-xs font-semibold tabular-nums">{fmtNumber(count)}</span>
    </button>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[13px] font-semibold">{title}</h3>
      {children}
    </section>
  );
}

export function SupportTrends({ overview, onPick }: { overview: SupportOverview; onPick: (pick: { rating: number } | { category: SupportCategory }) => void }) {
  const opinions = opinionsIn(overview);
  const average = averageRating(overview);
  const open = SUPPORT_CATEGORIES.map((category) => ({ category, count: overview.openCategories[category] ?? 0 })).filter(({ count }) => count > 0);
  open.sort((a, b) => b.count - a.count);
  const waiting = open.reduce((sum, { count }) => sum + count, 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2.5">
        <Figure
          label="Note moyenne"
          value={
            <>
              <Star className="h-[18px] w-[18px] fill-amber-400 text-amber-400" aria-hidden />
              {average ?? "—"}
              {average ? <span className="text-sm font-medium text-muted-foreground">/ 5</span> : null}
            </>
          }
          detail={opinions === 0 ? "pas encore d'avis" : `${fmtNumber(opinions)} avis sur 30 jours`}
        />
        <Figure label="Temps pour résoudre" value={overview.resolveMinutes === null ? "—" : delay(overview.resolveMinutes)} detail="médiane sur 30 jours" />
      </div>

      {opinions > 0 && (
        <Block title="Notes des 30 derniers jours">
          {[5, 4, 3, 2, 1].map((rating) => (
            <Line
              key={rating}
              count={overview.stars[rating - 1]}
              total={opinions}
              bar="bg-amber-400"
              title={`Voir les avis à ${rating} ${rating > 1 ? "étoiles" : "étoile"} (${overview.stars[rating - 1]})`}
              onClick={() => onPick({ rating })}
              name={
                <span className="flex w-9 shrink-0 items-center gap-1 tabular-nums">
                  {rating}
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
                </span>
              }
            />
          ))}
        </Block>
      )}

      <Block title="Problèmes à régler, par sujet">
        {open.length === 0 ? (
          <p className="px-2 text-sm text-muted-foreground">Aucun problème en attente.</p>
        ) : (
          open.map(({ category, count }) => {
            const { icon: Icon, tint } = CATEGORY_LOOK[category];
            return (
              <Line
                key={category}
                count={count}
                total={waiting}
                bar="bg-primary-500"
                title={`Voir les problèmes « ${categoryName(category, "fr")} » (${count} à régler)`}
                onClick={() => onPick({ category })}
                name={
                  <span className="flex w-[11.5rem] shrink-0 items-center gap-2">
                    <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-md", tint)}>
                      <Icon className="h-3.5 w-3.5" aria-hidden />
                    </span>
                    <span className="min-w-0 truncate text-[13px]">{categoryName(category, "fr")}</span>
                  </span>
                }
              />
            );
          })
        )}
      </Block>

      {overview.topics.length > 0 && (
        <Block title="Ce dont parlent les avis">
          <ul className="flex flex-wrap gap-1.5 px-2 pt-1">
            {overview.topics.map(({ id, n }) => (
              <li key={id} className="rounded-full bg-muted px-3 py-1 text-xs font-medium">
                {topicName(id, "fr")} <span className="ml-0.5 tabular-nums text-muted-foreground">{fmtNumber(n)}</span>
              </li>
            ))}
          </ul>
        </Block>
      )}
    </div>
  );
}
