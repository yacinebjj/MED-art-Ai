import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIVATION_PLAN_IDS, activationLink, bodyFromInput, codeBody, emptyCounts, packPlace, packSize, perPlan, type ActivationBatchView, type ActivationCodeView } from "@/lib/activation-codes";
import { buildBatchPdf, buildTicketsPdf, qrMatrix } from "@/lib/activation-codes-pdf";
import { PLANS } from "@/lib/pricing";

/** The partner's documents: the numbered sheet and the tickets to cut out with their QR. */
const batch: ActivationBatchView = {
  id: "lot", name: "Lot janvier", partner: "Librairie de la faculté", createdBy: "admin", createdAt: "2027-01-02T10:00:00Z",
  revokedAt: null, revokeReason: null, totals: emptyCounts(), byPlan: perPlan(emptyCounts),
};
const ticket = (plan: ActivationCodeView["plan"], seq: number, status: ActivationCodeView["status"] = "available"): ActivationCodeView => ({
  id: `${plan}-${seq}`, batchId: "lot", code: `MED-ABCD-EFGH-${String(2000 + seq)}`, plan, seq, status, createdAt: "2027-01-02T10:00:00Z",
  redeemedAt: null, redeemedBy: null, redeemedEmail: null, redeemedName: null, redeemedIp: null, redeemedUserAgent: null,
  previousPeriodEnd: null, newPeriodEnd: null, revokedAt: null, revokedBy: null, revokeReason: null,
});
const many = (plan: ActivationCodeView["plan"], count: number, status?: ActivationCodeView["status"]) => Array.from({ length: count }, (_, i) => ticket(plan, i + 1, status));

test("a ticket's link opens the subscription page with its code, under a name the sign-in never reads", () => {
  const url = new URL(activationLink("https://www.medartai.com/", "MED-ABCD-EFGH-JKMN"));
  assert.equal(url.pathname, "/dashboard/billing");
  assert.equal(url.searchParams.get("code"), null);
  assert.equal(bodyFromInput(url.searchParams.get("ticket") ?? ""), codeBody("MED-ABCD-EFGH-JKMN"));
});

test("the QR is square, of a size a phone reads easily, and differs for each code", async () => {
  const [a, b] = await Promise.all(["MED-ABCD-EFGH-JKMN", "MED-ABCD-EFGH-JKMP"].map((code) => qrMatrix(activationLink("https://www.medartai.com", code))));
  assert.ok(a.length === 37 && a.every((row) => row.length === 37), `${a.length} modules`);
  assert.notDeepEqual(a, b);
});

test("10 tickets a page, each plan apart, a pack never cut in two, sold tickets left out", async () => {
  const pages = async (codes: ActivationCodeView[]) => (await buildTicketsPdf(batch, codes))?.getNumberOfPages() ?? 0;
  assert.equal(await pages(many("individual_monthly", 30)), 3);
  assert.equal(await pages([...many("individual_monthly", 3), ...many("group_quad", 10), ...many("promo_annual", 20)]), 4);
  assert.equal(await pages([...many("individual_monthly", 29, "redeemed"), ticket("individual_monthly", 30)]), 1);
  assert.equal(await pages(many("individual_monthly", 5, "revoked")), 0);
  for (const plan of ACTIVATION_PLAN_IDS) {
    const size = packSize(plan);
    assert.equal(size, { individual: 1, group: 5, promo: 10 }[PLANS[plan].tier as "individual"]);
    assert.equal(10 % size, 0);
    assert.deepEqual([packPlace(plan, 1), packPlace(plan, size), packPlace(plan, size + 1)], [{ pack: 1, place: 1 }, { pack: 1, place: size }, { pack: 2, place: 1 }]);
  }
});

test("the sheet: same pages as before for the standard batch, and room for the signatures with every formula", async () => {
  const standard = (["individual_monthly", "individual_quad", "individual_annual"] as const).flatMap((plan) => many(plan, 30));
  assert.equal((await buildBatchPdf(batch, standard, "www.medartai.com")).getNumberOfPages(), 4);
  const all = ACTIVATION_PLAN_IDS.flatMap((plan) => many(plan, 10));
  assert.equal((await buildBatchPdf(batch, all, "www.medartai.com")).getNumberOfPages(), 2 + ACTIVATION_PLAN_IDS.length);
});
