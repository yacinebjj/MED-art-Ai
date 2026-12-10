import { NextResponse, type NextRequest } from "next/server";
import { adminError, adminJson, requireAdmin } from "@/lib/admin/guard";
import { AnnouncementError, createAnnouncement, listAnnouncements, setAnnouncementActive } from "@/lib/announcements";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Global announcement banner. Admin only (requireAdmin).
 *  GET                                                     latest 20 announcements
 *  POST { action: "create", message, tone, linkUrl?, linkLabel?, endsOn? }   publishes (replaces the active one)
 *  POST { action: "activate" | "deactivate", id }
 */
export async function GET() {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    return adminJson({ success: true, ...(await listAnnouncements()) });
  } catch (error) {
    return adminError("announcements", error);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (auth instanceof NextResponse) return auth;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    if (body?.action === "create") await createAnnouncement(body, auth.user.id);
    else if ((body?.action === "activate" || body?.action === "deactivate") && typeof body.id === "string" && UUID.test(body.id))
      await setAnnouncementActive(body.id, body.action === "activate");
    else return adminJson({ success: false, error: "Action invalide." }, 400);
    return adminJson({ success: true, ...(await listAnnouncements()) });
  } catch (error) {
    if (error instanceof AnnouncementError) return adminJson({ success: false, error: error.message }, error.status);
    return adminError("announcements", error);
  }
}
