import "./switch-off";
import { calls, files, resetCloud, tables, texts } from "./cloud";
import assert from "node:assert/strict";
import { test } from "node:test";
import { GET, POST } from "@/app/api/studio/explication/images/route";
import { orderLessonPictures } from "@/lib/explication-pictures/client";
import { allowPictures, lessonKey } from "@/lib/explication-pictures/store";
import { LESSON } from "./fixtures";
import { session } from "./session";

/** NEXT_PUBLIC_FEATURE_EXPLICATION_PICTURES=false: no picture is ordered, billed nor shown. */

test("interrupteur coupé : ni ticket, ni demande du navigateur, ni appel", async () => {
  resetCloud();
  const id = "00000000-0000-4000-b000-000000000001";
  session.userId = id;
  tables.set("studio_courses", [{ id: 1, user_id: id, explication: LESSON }]);
  await allowPictures(LESSON);
  orderLessonPictures(1, LESSON);
  const url = "https://app.test/api/studio/explication/images";
  assert.equal((await GET(new Request(`${url}?lesson=${lessonKey(LESSON)}`))).status, 404);
  assert.equal((await POST(new Request(url, { method: "POST", body: '{"courseId":1}' }))).status, 404);
  assert.deepEqual([files.size, calls.images, texts.length], [0, 0, 0]);
});
