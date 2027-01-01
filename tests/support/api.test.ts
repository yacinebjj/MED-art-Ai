import { SUPABASE, cloud } from "./cloud";
import { world } from "./stand-ins";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before, beforeEach, describe } from "node:test";
import sharp from "sharp";
import { NextRequest } from "next/server";
import { GET as adminRead, POST as adminWrite } from "@/app/api/admin/support/route";
import { GET as readOwn, POST as send } from "@/app/api/support/route";
import { latestSupportNews } from "@/lib/support-server";
import type { SupportAdminData, SupportAdminRow, SupportHistoryResponse, SupportSendResponse } from "@/lib/support";
import { MEDICAL_REPORTS, migration, noPostgres, quote, startPostgres, type Database } from "./postgres";

/** The routes themselves, with the app's real Supabase client, over the real database. */
describe("the routes of « Support & Avis »", { skip: noPostgres }, () => {
  let db: Database;
  const APP = "https://app.test";
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

  const signIn = async (name = "Amel Benali") => {
    const id = randomUUID();
    const user = { id, email: `${name.toLowerCase().replace(/\s/g, ".")}@example.test`, user_metadata: { full_name: name } };
    await db.run("owner", `insert into auth.users values ('${id}', ${quote(user.email)})`);
    cloud.users.push(user);
    world.user = user;
    return user;
  };
  const asAdmin = () => (world.user = { id: randomUUID(), email: "admin@example.test" });

  const problem = (more: object = {}) => ({ type: "issue", category: "audio", message: "Je n'entends pas la voix du Mode Tableau.", clientKey: randomUUID(), context: { page: "/dashboard/module/12?course=345&code=SECRET", language: "fr", touch: true }, ...more });
  const post = async (payload: unknown, { picture, headers = {} }: { picture?: Blob; headers?: Record<string, string> } = {}) => {
    const body = new FormData();
    body.set("payload", typeof payload === "string" ? payload : JSON.stringify(payload));
    if (picture) body.set("screenshot", picture, "capture.png");
    world.headers = new Headers({ "user-agent": IPHONE });
    const response = await send(new NextRequest(`${APP}/api/support`, { method: "POST", body, headers: { origin: APP, host: "app.test", "user-agent": IPHONE, ...headers } }));
    return { status: response.status, headers: response.headers, body: (await response.json()) as SupportSendResponse };
  };
  const sent = async (...args: Parameters<typeof post>) => {
    const { status, body } = await post(...args);
    assert.equal(status, 200, JSON.stringify(body));
    assert.ok(body.success);
    return body;
  };
  const list = async (query = "") => {
    const response = await adminRead(new NextRequest(`${APP}/api/admin/support${query}`));
    return { status: response.status, body: (await response.json()) as SupportAdminData & { error?: string } };
  };
  const change = async (body: unknown, headers: Record<string, string> = {}) => {
    const response = await adminWrite(new NextRequest(`${APP}/api/admin/support`, { method: "POST", body: JSON.stringify(body), headers: { origin: APP, host: "app.test", ...headers } }));
    return { status: response.status, body: (await response.json()) as { success: boolean; error?: string; ticket?: SupportAdminRow } };
  };
  const row = async (id: string) => (await db.rows("owner", `select * from public.support_tickets where id = '${id}'`))[0];
  const picture = (width = 390, height = 844) => sharp({ create: { width, height, channels: 3, background: "#7c3aed" } });

  before(async () => {
    db = await startPostgres("api");
    cloud.database = db;
  });
  after(() => db?.stop());
  beforeEach(() => {
    world.user = null;
    world.pushes.length = 0;
    world.alerts.length = 0;
    cloud.storageDown = null;
    cloud.journal.length = 0;
  });

  test("a problem arrives with its context, in the name of whoever is signed in", async () => {
    const amel = await signIn();
    const { ticket, screenshot } = await sent(problem({ user_id: randomUUID(), status: "resolved", admin_note: "x" }));
    assert.equal(screenshot, "none");
    assert.deepEqual([ticket.type, ticket.category, ticket.rating, ticket.status, ticket.reply], ["issue", "audio", null, "new", null]);
    const saved = await row(ticket.id);
    assert.deepEqual([saved.user_id, saved.status, saved.admin_note], [amel.id, "new", null]);
    assert.deepEqual(saved.metadata, { page: "/dashboard/module/12?course=345", language: "fr", touch: true, device: "iPhone · Safari", userAgent: IPHONE });
    assert.deepEqual(cloud.journal.map(({ user_id, kind }) => [user_id, kind]), [[amel.id, "support_issue"]]);
  });

  test("nothing is taken from a stranger, another site or a broken form", async () => {
    const before = cloud.requests;
    assert.deepEqual([(await post(problem())).status, (await readOwn()).status], [401, 401]);
    await signIn();
    assert.equal((await post(problem(), { headers: { origin: "https://evil.example" } })).status, 403);
    for (const [payload, reason] of [
      ["{", "invalid"],
      ["[]", "invalid"],
      [{ ...problem(), type: "spam" }, "type"],
      [{ ...problem(), category: "urgent" }, "category"],
      [{ ...problem(), message: "aide" }, "message_short"],
      [{ ...problem(), message: "a".repeat(2001) }, "message_long"],
      [{ ...problem(), clientKey: "1" }, "invalid"],
    ] as const) {
      const { status, body } = await post(payload);
      assert.deepEqual([status, body], [400, { success: false, reason }]);
    }
    assert.equal(cloud.requests, before);
  });

  test("the same sending received twice is one message, completed by its picture", async () => {
    const amel = await signIn();
    const payload = problem();
    const png = new Blob([new Uint8Array(await picture().png().toBuffer())], { type: "image/png" });
    const [first, second] = [await sent(payload), await sent(payload, { picture: png })];
    assert.equal(first.ticket.id, second.ticket.id);
    assert.deepEqual([first.screenshot, second.screenshot], ["none", "saved"]);
    assert.equal((await db.rows("owner", `select id from public.support_tickets where user_id = '${amel.id}'`)).length, 1);
    assert.equal(cloud.journal.length, 1);
    assert.equal((await sent(payload, { picture: png })).screenshot, "saved");
  });

  test("a picture is kept as a clean copy, in its author's private folder", async () => {
    const amel = await signIn();
    const photo = await picture(3000, 2000).withExif({ IFD0: { Make: "Phone", Copyright: "Amel" }, IFD3: { GPSLatitude: "36/1 45/1 0/1" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    assert.ok((await sharp(photo).metadata()).exif);
    const { ticket, screenshot } = await sent(problem(), { picture: new Blob([new Uint8Array(photo)], { type: "image/jpeg" }) });
    assert.equal(screenshot, "saved");
    const file = cloud.files.get(`support-screenshots/${amel.id}/${ticket.id}.webp`);
    assert.ok(file);
    const facts = await sharp(file.body).metadata();
    assert.deepEqual([facts.format, facts.width, facts.height, facts.exif, facts.xmp], ["webp", 1600, 2400, undefined, undefined]);
    assert.equal((await row(ticket.id)).screenshot_path, `${amel.id}/${ticket.id}.webp`);
  });

  test("what is not a picture is refused before anything is written", async () => {
    const amel = await signIn();
    for (const content of ["<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>", "<html>", "GIF89a", "%PDF-1.7"]) {
      const { status, body } = await post(problem(), { picture: new Blob([content], { type: "image/png" }) });
      assert.deepEqual([status, body], [415, { success: false, reason: "image_format" }]);
    }
    const heavy = await post(problem(), { picture: new Blob([new Uint8Array(3 * 1024 * 1024 + 1)], { type: "image/png" }) });
    assert.deepEqual([heavy.status, heavy.body], [413, { success: false, reason: "image_size" }]);
    assert.equal((await db.rows("owner", `select id from public.support_tickets where user_id = '${amel.id}'`)).length, 0);
  });

  test("a picture that cannot be kept never costs the message", async () => {
    await signIn();
    const png = await picture().png().toBuffer();
    cloud.storageDown = 500;
    const lost = await sent(problem(), { picture: new Blob([new Uint8Array(png)], { type: "image/png" }) });
    assert.equal(lost.screenshot, "failed");
    cloud.storageDown = null;
    // Cut in the middle: it looks like a PNG, and does not open.
    const cut = await sent(problem(), { picture: new Blob([new Uint8Array(png.subarray(0, png.length / 2))], { type: "image/png" }) });
    assert.equal(cut.screenshot, "failed");
    assert.deepEqual([(await row(lost.ticket.id)).screenshot_path, (await row(cut.ticket.id)).screenshot_path], [null, null]);
  });

  test("the sixth message of the hour is refused, with the wait, whatever the server", async () => {
    await signIn();
    for (let i = 0; i < 5; i += 1) await sent(problem());
    const { status, headers, body } = await post(problem());
    assert.equal(status, 429);
    assert.ok(!body.success && body.reason === "limited" && body.retryAfter! > 3500 && body.retryAfter! <= 3600);
    assert.equal(headers.get("retry-after"), String(body.retryAfter));
    assert.equal(headers.get("cache-control"), "private, no-store, max-age=0");
  });

  test("a page that keeps sending is stopped before the database", async () => {
    await signIn();
    for (let i = 0; i < 10; i += 1) await post(problem());
    const before = cloud.requests;
    const { status, body } = await post(problem());
    assert.equal(status, 429);
    assert.ok(!body.success && body.retryAfter! > 500);
    assert.equal(cloud.requests, before);
  });

  test("a student reads their own messages and the answers, never the internal note", async () => {
    await signIn("Badis Cherif");
    await sent(problem({ message: "Le message de quelqu'un d'autre." }));
    await signIn();
    const { ticket } = await sent(problem());
    await db.run("service_role", `update public.support_tickets set admin_note = 'NOTE SECRÈTE', admin_reply = 'C''est corrigé.', status = 'in_progress' where id = '${ticket.id}'`);
    const response = await readOwn();
    const text = await response.text();
    const { available, tickets } = JSON.parse(text) as SupportHistoryResponse;
    assert.ok(available);
    assert.deepEqual(tickets.map(({ id, status, reply }) => [id, status, reply]), [[ticket.id, "in_progress", "C'est corrigé."]]);
    assert.ok(!/NOTE|note|metadata|screenshot|quelqu'un d'autre/.test(text), text);
  });

  test("the console is closed to students", async () => {
    await signIn();
    const { ticket } = await sent(problem());
    assert.deepEqual([(await list()).status, (await list("?summary=1")).status, (await change({ id: ticket.id, status: "resolved" })).status], [403, 403, 403]);
    world.user = null;
    assert.deepEqual([(await list()).status, (await change({ id: ticket.id, status: "resolved" })).status], [401, 401]);
    asAdmin();
    assert.equal((await change({ id: ticket.id, status: "resolved" }, { origin: "https://evil.example" })).status, 403);
    assert.equal((await row(ticket.id)).status, "new");
  });

  test("the team sees who wrote, from where, and the picture", async () => {
    const amel = await signIn("Yousra Mansouri");
    const png = new Blob([new Uint8Array(await picture().png().toBuffer())], { type: "image/png" });
    const { ticket } = await sent(problem({ message: "La génération du résumé reste bloquée." }), { picture: png });
    asAdmin();
    const { body } = await list("?type=issue&status=new&q=mansouri");
    assert.ok(body.available);
    assert.equal(body.rows.length, 1);
    const [found] = body.rows;
    assert.deepEqual([found.id, found.userId, found.name, found.email], [ticket.id, amel.id, "Yousra Mansouri", amel.email]);
    assert.equal(found.context.page, "/dashboard/module/12?course=345");
    assert.equal(found.screenshotUrl, `${SUPABASE}/storage/v1/object/sign/support-screenshots/${amel.id}/${ticket.id}.webp?token=600`);
    for (const query of ["?q=GENERATION%20du%20resume", `?q=${ticket.id.slice(0, 6)}`, "?q=yousra.mansouri%40example", `?q=%23${ticket.id.slice(0, 6).toUpperCase()}`]) assert.deepEqual((await list(query)).body.rows.map(({ id }) => id), [ticket.id], query);
    assert.equal((await list("?q=mansouri&type=feedback")).body.rows.length, 0);
    assert.equal((await list("?q=mansouri&status=resolved")).body.rows.length, 0);
    assert.equal((await list("?q=%25")).body.rows.length, 0);
    const [{ fresh }] = await db.rows<{ fresh: number }>("owner", "select count(*)::int as fresh from public.support_tickets where status = 'new'");
    assert.deepEqual((await list("?summary=1")).body, { available: true, fresh } as unknown);
    assert.equal(body.overview.counts.issue.new + body.overview.counts.feedback.new, fresh);
  });

  test("a row written without the server cannot disturb the console", async () => {
    const amel = await signIn("Rayan Haddad");
    const odd = { page: "javascript:alert(1)", place: "a\nb", device: { x: 1 }, failures: "none", topics: ["<img src=x>", "qcm"], html: "<script>alert(1)</script>" };
    const write = (type: string, metadata: unknown) =>
      db.run({ student: amel.id }, `insert into public.support_tickets (user_id, type, rating, category, message, metadata) values ('${amel.id}', '${type}', ${type === "feedback" ? 5 : "null"}, ${type === "feedback" ? "null" : "'bug'"}, 'Écrit sans passer par le serveur.', ${quote(JSON.stringify(metadata))})`);
    await write("feedback", odd);
    await write("feedback", { topics: "qcm" });
    await write("issue", { topics: { qcm: 1 }, page: ["/dashboard"] });
    asAdmin();
    const { status, body } = await list("?q=sans%20passer%20par");
    assert.equal(status, 200);
    assert.deepEqual(body.rows.map(({ context }) => context), [{}, {}, { place: "a b", topics: ["qcm"] }]);
    assert.ok(body.overview.topics.length > 0 && body.overview.topics.every(({ id }) => id === "qcm"), JSON.stringify(body.overview.topics));
    const answered = await change({ id: body.rows[0].id, reply: "Merci, c'est noté." });
    assert.equal(answered.status, 200);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(world.pushes[0].body, "L'équipe a répondu à ton message.");
  });

  test("the list goes on from page to page", async () => {
    await db.run("owner", "delete from public.support_tickets");
    const amel = await signIn();
    await db.run(
      "owner",
      `alter table public.support_tickets disable trigger support_tickets_guard;
       insert into public.support_tickets (user_id, type, rating, message, created_at)
         select '${amel.id}', 'feedback', 1 + n % 5, 'Un avis parmi beaucoup.', now() - (n / 3) * interval '1 day' from generate_series(1, 95) n;
       alter table public.support_tickets enable trigger support_tickets_guard;`
    );
    asAdmin();
    const seen: string[] = [];
    let next: string | null = "";
    let pages = 0;
    while (next !== null) {
      const { body }: { body: SupportAdminData } = await list(next ? `?cursor=${encodeURIComponent(next)}` : "");
      seen.push(...body.rows.map(({ id }) => id));
      next = body.next;
      pages += 1;
    }
    assert.deepEqual([pages, seen.length, new Set(seen).size], [3, 95, 95]);
    assert.equal((await list("?rating=5")).body.rows.length, 19);
    assert.equal((await list("?cursor=nothing")).body.rows.length, 40);
  });

  test("the team moves a message forward, keeps its note, answers the student", async () => {
    const amel = await signIn();
    const { ticket } = await sent(problem({ context: { language: "en" } }));
    asAdmin();
    const taken = await change({ id: ticket.id, status: "in_progress", note: "  Reproduit sur iPhone.\r\nVoir le lecteur.  " });
    assert.deepEqual([taken.status, taken.body.ticket!.status, taken.body.ticket!.note, taken.body.ticket!.resolvedAt], [200, "in_progress", "Reproduit sur iPhone.\nVoir le lecteur.", null]);
    assert.equal(world.pushes.length, 0);

    const answered = await change({ id: ticket.id, status: "resolved", reply: "It is fixed, thank you!" });
    assert.ok(answered.body.ticket!.repliedAt && answered.body.ticket!.resolvedAt);
    assert.equal(answered.body.ticket!.note, "Reproduit sur iPhone.\nVoir le lecteur.");
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(world.pushes, [{ userId: amel.id, title: "MedArt AI · Support", body: "The team has answered your message.", url: "/dashboard?support=suivi" }]);
    // Saved again without a change, or taken away: nobody is disturbed.
    await change({ id: ticket.id, reply: "It is fixed, thank you!" });
    assert.equal((await change({ id: ticket.id, reply: "" })).body.ticket!.reply, null);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(world.pushes.length, 1);
  });

  test("a change that means nothing is refused", async () => {
    await signIn();
    const { ticket } = await sent(problem());
    asAdmin();
    for (const body of [null, {}, { id: "1", status: "new" }, { id: ticket.id }, { id: ticket.id, status: "closed" }, { id: ticket.id, note: 3 }, { id: ticket.id, note: "a".repeat(4001) }, { id: ticket.id, reply: "a".repeat(2001) }]) {
      assert.equal((await change(body)).status, 400, JSON.stringify(body)?.slice(0, 80));
    }
    assert.equal((await change({ id: randomUUID(), status: "new" })).status, 404);
  });

  test("the bell tells the last answer, or a problem solved, while it is news", async () => {
    const amel = await signIn();
    const [first, second, opinion] = [(await sent(problem())).ticket, (await sent(problem())).ticket, (await sent({ type: "feedback", rating: 5, message: "J'adore les Slides !", clientKey: randomUUID() })).ticket];
    assert.equal(await latestSupportNews(amel.id), null);
    asAdmin();
    await change({ id: opinion.id, status: "resolved" });
    assert.equal(await latestSupportNews(amel.id), null);
    await change({ id: first.id, status: "resolved" });
    assert.deepEqual([(await latestSupportNews(amel.id))?.id, (await latestSupportNews(amel.id))?.kind], [first.id, "resolved"]);
    await change({ id: second.id, reply: "On regarde." });
    assert.deepEqual([(await latestSupportNews(amel.id))?.id, (await latestSupportNews(amel.id))?.kind], [second.id, "reply"]);
    await db.run("owner", `alter table public.support_tickets disable trigger support_tickets_touch; update public.support_tickets set replied_at = replied_at - interval '15 days', resolved_at = resolved_at - interval '15 days' where user_id = '${amel.id}'; alter table public.support_tickets enable trigger support_tickets_touch;`);
    assert.equal(await latestSupportNews(amel.id), null);
  });

  describe("a medical error", () => {
    const about = { kind: "passage", text: "Aspirine 500 mg chez l'enfant fébrile." };
    const wrong = (more: object = {}) =>
      problem({ category: "medical", message: "L'aspirine est contre-indiquée chez l'enfant.", context: { page: "/dashboard/module/12?course=345", place: "Explication — Fièvre", about, medical: true, category: "x" }, ...more });
    /** In the database, as the student reads it, as the team reads it. */
    const seen = async (id: string) => {
      const own = ((await (await readOwn()).json()) as { tickets: SupportHistoryResponse["tickets"] }).tickets.find((ticket) => ticket.id === id)!;
      const student = world.user;
      asAdmin();
      const team = (await list(`?q=${id.slice(0, 8)}`)).body.rows.find((ticket) => ticket.id === id)!;
      world.user = student;
      const { category, metadata } = await row(id);
      return { kept: category, marked: (metadata as { medical?: unknown }).medical, own: own.category, team: team.category, context: team.context };
    };
    const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

    test("arrives with the passage, and the team's phones tell it once", async () => {
      await signIn("Lina Saidi");
      const payload = wrong();
      const { ticket } = await sent(payload);
      assert.deepEqual([ticket.category, ticket.status], ["medical", "new"]);
      // This database does not know the word yet: kept under the nearest one, shown as what it is.
      const before = await seen(ticket.id);
      assert.deepEqual([before.kept, before.marked, before.own, before.team], ["generation", true, "medical", "medical"]);
      assert.deepEqual([before.context.about, before.context.place, "medical" in before.context], [about, "Explication — Fièvre", false]);

      assert.equal((await sent(payload)).ticket.id, ticket.id);
      await settled();
      assert.deepEqual(world.alerts, [
        { title: "🩺 MedArt AI Admin — Erreur médicale signalée", body: "Explication — Fièvre · « L'aspirine est contre-indiquée chez l'enfant. »", url: "/admin?tab=support", tag: `medart-admin-medical-${ticket.id}` },
      ]);
      await sent(wrong({ message: `Ligne une.\n${"mot ".repeat(60)}`, context: {} }));
      await settled();
      // On a phone: one line, cut at 120 characters.
      assert.equal(world.alerts[1].body, `« Ligne une. ${"mot ".repeat(27)}m… »`);
    });

    test("nobody can pass another message for one", async () => {
      await signIn("Walid Kaci");
      const { ticket } = await sent(problem({ category: "generation", context: { medical: true, metadata: { medical: true } } }));
      const found = await seen(ticket.id);
      assert.deepEqual([found.kept, found.marked, found.own, found.team], ["generation", undefined, "generation", "generation"]);
      await settled();
      assert.equal(world.alerts.length, 0);
    });

    test("the heaviest report a browser can send is kept", async () => {
      await signIn("Ines Brahimi");
      for (const sign of ["ض", "🩺", '"', "€"]) {
        const long = sign.repeat(9000);
        const { ticket } = await sent(wrong({ message: sign.repeat(2000), context: { page: `/${long}`, place: long, trail: Array(9).fill(`/${long}`), error: long, failures: Array(9).fill({ path: `/${"a".repeat(300)}`, status: 500, ago: 90 }), about: { kind: "question", text: long } } }));
        assert.ok((await seen(ticket.id)).context.about!.text.endsWith("…"));
      }
    });

    test("its migration gives the reports already received their own name, twice without harm, and can be undone", async () => {
      await signIn("Nadir Cherif");
      const { ticket } = await sent(wrong());
      const { ticket: other } = await sent(problem({ category: "generation" }));
      const everything = () => db.rows("owner", "select id, type, rating, message, status, admin_note, created_at, metadata - 'medical' as metadata from public.support_tickets order by id");
      const before = await everything();
      for (let run = 0; run < 2; run += 1) assert.equal((await db.run("owner", migration(MEDICAL_REPORTS))).split("\n").at(-1), "t|0");
      assert.deepEqual(await everything(), before);
      const after = await seen(ticket.id);
      assert.deepEqual([after.kept, after.marked, after.own, after.team], ["medical", undefined, "medical", "medical"]);
      assert.deepEqual(after.context.about, about);
      assert.equal((await seen(other.id)).kept, "generation");

      const { ticket: direct } = await sent(wrong());
      const found = await seen(direct.id);
      assert.deepEqual([found.kept, found.marked, found.own, found.team], ["medical", undefined, "medical", "medical"]);
      asAdmin();
      assert.ok((await list()).body.overview.openCategories.medical! >= 2);
      // The first migration, run again after it, leaves the new word alone.
      await db.run("owner", migration());
      assert.equal((await row(direct.id)).category, "medical");

      const whole = await everything();
      const undo = migration(MEDICAL_REPORTS).split("-- To undo")[1].split("\n").slice(1).map((line) => line.replace(/^--\s*/, "")).join("\n");
      await db.run("owner", undo);
      assert.deepEqual([(await row(direct.id)).category, ((await row(direct.id)).metadata as { medical?: unknown }).medical], ["generation", true]);
      assert.deepEqual(await everything(), whole);
    });
  });

  test("before the migration, everything says so and nothing breaks", async () => {
    const amel = await signIn();
    const bare = await startPostgres("api", { migrated: false });
    cloud.database = bare;
    try {
      const { status, body } = await post(problem());
      assert.deepEqual([status, body], [503, { success: false, reason: "missing" }]);
      assert.deepEqual(await (await readOwn()).json(), { success: true, available: false, tickets: [] });
      assert.equal(await latestSupportNews(amel.id), null);
      asAdmin();
      assert.deepEqual((await list("?summary=1")).body, { available: false, fresh: 0 } as unknown);
      const { status: read, body: page } = await list();
      assert.deepEqual([read, page.available, page.rows], [200, false, []]);
      const refused = await change({ id: randomUUID(), status: "new" });
      assert.equal(refused.status, 503);
      assert.match(refused.body.error!, /20261229_support_tickets\.sql/);
    } finally {
      cloud.database = db;
      await bare.stop({ database: true });
    }
  });
});
