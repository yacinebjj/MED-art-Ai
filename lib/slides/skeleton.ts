import { ASSET_COUNT, MAX_SLIDES, MIN_DISTINCT_RATIO, MIN_SLIDES, type Filiere } from "@/lib/slides/constants";
import { MAX_TEMPLATE_USES, TEMPLATES, type SlideTemplateId } from "@/lib/slides/registry";

/**
 * The order of a deck, before a word of its slides is written: which
 * template, which message, which illustrations. The model proposes, this
 * file makes it lawful — cover first, never the same template twice in a
 * row, at least 65% of distinct templates, each template with its exact
 * number of illustrations, the twelve illustrations all shown, 12 to 22
 * slides. Deterministic, and free: no second model call.
 */

export interface SlidePlan {
  template: SlideTemplateId;
  /** "" when the slide was added or re-aimed here: the writer titles it from its illustrations or its role. */
  title: string;
  focus: string;
  /** asset_index of each illustration it shows. */
  assets: number[];
}

type Templated = { template: SlideTemplateId };

const visualsOf = (template: SlideTemplateId) => TEMPLATES[template].visuals;
const uses = (slides: readonly Templated[], template: SlideTemplateId) => slides.filter((slide) => slide.template === template).length;

export function distinctRatio(slides: readonly Templated[]): number {
  return slides.length === 0 ? 0 : new Set(slides.map((slide) => slide.template)).size / slides.length;
}

export function planProblems(plans: readonly SlidePlan[]): string[] {
  const problems: string[] = [];
  if (plans[0]?.template !== "hero_cover") problems.push("cover");
  if (plans.length < MIN_SLIDES || plans.length > MAX_SLIDES) problems.push(`${plans.length} slides`);
  if (plans.some((plan, i) => i > 0 && plans[i - 1].template === plan.template)) problems.push("same template twice in a row");
  if (distinctRatio(plans) < MIN_DISTINCT_RATIO) problems.push("too few distinct templates");
  if (plans.some((plan) => plan.assets.length !== visualsOf(plan.template) || new Set(plan.assets).size !== plan.assets.length)) problems.push("illustrations per slide");
  const used = new Set(plans.flatMap((plan) => plan.assets));
  if (used.size !== ASSET_COUNT) problems.push(`${ASSET_COUNT - used.size} illustration(s) never shown`);
  return problems;
}

/** The single-illustration templates whose content has the same shape: one can become the other at any time. */
export const SINGLE_VISUALS = ["split_big_visual", "annotated_spotlight", "visual_zoom_stack"] as const satisfies readonly SlideTemplateId[];

/** Added when a plan is too short: any course can fill them. */
const FILLERS: readonly SlideTemplateId[] = [
  "learning_objectives",
  "key_takeaways_grid",
  "mini_qcm_check",
  "section_divider",
  "mechanism_cascade",
  "quad_matrix_2x2",
  "clinical_case_vignette",
  "red_flag_alert",
  "differential_table",
  "timeline_flow",
];
/** These close a deck: nothing is inserted after them. */
const CLOSING: ReadonlySet<SlideTemplateId> = new Set(["key_takeaways_grid", "mini_qcm_check", "mnemonic_anchor", "clinical_case_vignette"]);

/** Reorders so that no template follows itself; each slide keeps its content. False when it could not. */
export function separate<T extends Templated>(slides: T[]): boolean {
  const clash = (list: readonly T[], i: number) => i > 0 && i < list.length && list[i - 1].template === list[i].template;
  for (let i = 1; i < slides.length; i += 1) {
    if (!clash(slides, i)) continue;
    let settled = false;
    for (let distance = 1; distance < slides.length && !settled; distance += 1) {
      for (const j of [i + distance, i - 1 - distance]) {
        if (j < 1 || j >= slides.length || settled) continue;
        const next = [...slides];
        [next[i], next[j]] = [next[j], next[i]];
        if (![i, i + 1, j, j + 1].some((k) => clash(next, k))) {
          [slides[i], slides[j]] = [slides[j], slides[i]];
          settled = true;
        }
      }
    }
    if (!settled) return false;
  }
  return true;
}

export function repairPlan(raw: readonly SlidePlan[], filiere: Filiere): SlidePlan[] {
  const allowed = (template: SlideTemplateId) => {
    const only = TEMPLATES[template].only;
    return !only || only === filiere;
  };
  const cover: SlidePlan = { ...(raw.find((plan) => plan.template === "hero_cover") ?? { template: "hero_cover", title: "", focus: "", assets: [] }) };
  const rest: SlidePlan[] = raw
    .filter((plan) => plan.template !== "hero_cover")
    .map((plan) => ({ ...plan, assets: [...plan.assets], template: allowed(plan.template) ? plan.template : (TEMPLATES[plan.template].kin.find(allowed) ?? plan.template) }))
    .filter((plan) => allowed(plan.template));

  // 1. No template more than twice: its message moves to a kin template, or leaves.
  for (let i = 0; i < rest.length; i += 1) {
    const before = rest.slice(0, i);
    const repeated = uses(before, rest[i].template) >= MAX_TEMPLATE_USES || before[i - 1]?.template === rest[i].template;
    if (!repeated) continue;
    const kin = TEMPLATES[rest[i].template].kin.filter(allowed);
    const free = kin.find((id) => uses(rest, id) === 0) ?? kin.find((id) => uses(rest, id) < MAX_TEMPLATE_USES && before[i - 1]?.template !== id);
    if (free) rest[i].template = free;
    else if (uses(before, rest[i].template) >= MAX_TEMPLATE_USES) rest.splice(i--, 1);
  }

  const all = () => [cover, ...rest];
  const usage = (index: number) => all().reduce((n, plan) => n + plan.assets.filter((asset) => asset === index).length, 0);
  const everyAsset = Array.from({ length: ASSET_COUNT }, (_, i) => i + 1);
  const unused = () => everyAsset.filter((index) => usage(index) === 0);
  /** A pure text slide leaves first: a repeated template, then the last one that does not close the deck. */
  const dropOne = (): boolean => {
    const text = rest.map((plan, i) => ({ plan, i })).filter(({ plan }) => visualsOf(plan.template) === 0);
    const repeated = [...text].reverse().find(({ plan }) => uses(rest, plan.template) > 1);
    const victim = repeated ?? [...text].reverse().find(({ plan }) => !CLOSING.has(plan.template)) ?? text[text.length - 1];
    if (!victim) return false;
    rest.splice(victim.i, 1);
    return true;
  };

  // 2. Not more than 22 slides.
  while (rest.length > MAX_SLIDES - 1) if (!dropOne()) rest.pop();

  // 3. Each template shows its exact number of illustrations.
  for (const plan of all()) plan.assets = Array.from(new Set(plan.assets.filter((index) => everyAsset.includes(index)))).slice(0, visualsOf(plan.template));
  for (const plan of all()) {
    const reaimed = plan.assets.length === 0;
    while (plan.assets.length < visualsOf(plan.template)) {
      const candidates = everyAsset.filter((index) => !plan.assets.includes(index)).sort((a, b) => usage(a) - usage(b) || a - b);
      plan.assets.push(candidates[0]);
      if (reaimed && plan !== cover) Object.assign(plan, { title: "", focus: "" });
    }
  }

  // 4. The twelve illustrations are all shown: first in place of one shown twice, then on slides of their own.
  for (const plan of rest) {
    for (let k = 0; k < plan.assets.length; k += 1) {
      const next = unused()[0];
      if (next === undefined) break;
      const again = rest.reduce((n, other) => n + other.assets.filter((asset) => asset === plan.assets[k]).length, 0) > 1;
      if (!again || plan.template === "normal_vs_pathologic") continue;
      plan.assets[k] = next;
      Object.assign(plan, { title: "", focus: "" });
    }
  }
  for (let left = unused(); left.length > 0; left = unused()) {
    const single = [...SINGLE_VISUALS].sort((a, b) => uses(rest, a) - uses(rest, b))[0];
    const template: SlideTemplateId =
      left.length >= 4 && uses(rest, "atlas_gallery_4") === 0
        ? "atlas_gallery_4"
        : left.length >= 3 && uses(rest, "trio_cards_visual") === 0
          ? "trio_cards_visual"
          : left.length >= 2 && uses(rest, "dual_compare_visual") === 0
            ? "dual_compare_visual"
            : left.length >= 4 && uses(rest, "atlas_gallery_4") < MAX_TEMPLATE_USES
              ? "atlas_gallery_4"
              : single;
    if (rest.length >= MAX_SLIDES - 1 && !dropOne()) break;
    let at = rest.length;
    while (at > 0 && CLOSING.has(rest[at - 1].template)) at -= 1;
    rest.splice(at, 0, { template, title: "", focus: "", assets: left.slice(0, visualsOf(template)) });
  }

  // 5. At least 12 slides.
  for (const template of FILLERS) {
    if (rest.length >= MIN_SLIDES - 1) break;
    if (uses(rest, template) > 0) continue;
    const plan: SlidePlan = { template, title: "", focus: "", assets: [] };
    if (template === "learning_objectives") rest.unshift(plan);
    else if (CLOSING.has(template)) rest.push(plan);
    else rest.splice(Math.ceil(rest.length / 2), 0, plan);
  }

  // 6. At least 65% of distinct templates.
  while (distinctRatio(all()) < MIN_DISTINCT_RATIO) {
    let changed = false;
    for (let i = rest.length - 1; i >= 0 && !changed; i -= 1) {
      if (uses(rest, rest[i].template) < 2) continue;
      const fresh = TEMPLATES[rest[i].template].kin.find((id) => allowed(id) && uses(rest, id) === 0);
      if (fresh) {
        rest[i].template = fresh;
        changed = true;
      }
    }
    if (changed) continue;
    if (rest.length > MIN_SLIDES - 1) {
      if (!dropOne()) break;
      continue;
    }
    // At the minimum already: a repeated slide gives its place to a template the deck does not have.
    const filler = FILLERS.find((id) => uses(rest, id) === 0);
    const spare = rest.findIndex((plan) => uses(rest, plan.template) > 1 && plan.assets.every((asset) => usage(asset) > 1));
    if (!filler || spare < 0) break;
    rest[spare] = { template: filler, title: "", focus: "", assets: [] };
  }

  const plans = all();
  separate(plans);
  const problems = planProblems(plans);
  if (problems.length > 0) throw new Error(`Plan des slides inexploitable : ${problems.join(", ")}.`);
  return plans;
}
