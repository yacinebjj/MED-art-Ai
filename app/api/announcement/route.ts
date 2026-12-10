import { NextResponse } from "next/server";
import { readActiveAnnouncement } from "@/lib/announcements";

export const runtime = "nodejs";
// Never prerendered at build time: the CDN caches it instead (Cache-Control below).
export const dynamic = "force-dynamic";

/**
 * The announcement banner every student may see (components/layout/AnnouncementBanner).
 * Public and cached 60 s at the edge: hundreds of students cost one database read a minute.
 */
export async function GET() {
  const active = await readActiveAnnouncement();
  const announcement = active ? { id: active.id, message: active.message, tone: active.tone, linkUrl: active.linkUrl, linkLabel: active.linkLabel } : null;
  return NextResponse.json(
    { announcement },
    { headers: { "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300" } }
  );
}
