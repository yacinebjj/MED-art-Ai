import { NextResponse } from "next/server";
import { productionCommit } from "@/lib/military/report";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

/** A monitor waits a few seconds at most: what has not answered by then is down for a student too. */
const ANSWER_WITHIN_MS = 5_000;
/** Anyone can ask for this address: one look serves them all for a while. */
const LOOK_KEPT_MS = 15_000;

interface Look {
  ok: boolean;
  database: boolean;
  signIn: boolean;
  release: string | null;
  at: string;
}

let last: { look: Promise<Look>; until: number } | null = null;

async function readsDatabase(): Promise<boolean> {
  const { error } = await getSupabaseAdmin().from("subscriptions").select("user_id").limit(1).abortSignal(AbortSignal.timeout(ANSWER_WITHIN_MS));
  return !error;
}

async function signsIn(): Promise<boolean> {
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  const answer = await fetch(`${process.env.SUPABASE_URL}/auth/v1/health`, { headers: { apikey: key }, cache: "no-store", signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
  return answer.ok;
}

async function takeLook(): Promise<Look> {
  const works = (check: () => Promise<boolean>) => (isSupabaseConfigured() ? check().catch(() => false) : false);
  const [database, signIn] = await Promise.all([works(readsDatabase), works(signsIn)]);
  return { ok: database && signIn, database, signIn, release: productionCommit()?.slice(0, 7) ?? null, at: new Date().toISOString() };
}

/**
 * GET /api/health — for an outside monitor that asks every minute or so: 200
 * when a student can sign in and find their courses, 503 when they cannot.
 * From outside, it also sees what the app cannot say of itself: the whole site
 * down, where no answer comes at all. Open to anyone; says nothing of anyone.
 */
export async function GET() {
  if (!last || Date.now() > last.until) last = { look: takeLook(), until: Date.now() + LOOK_KEPT_MS };
  const look = await last.look;
  return NextResponse.json(look, { status: look.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
