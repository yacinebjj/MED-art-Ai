import type { ComponentType } from "react";
import type { SlideTemplateId } from "@/lib/slides/registry";
import type { SlideOf } from "@/lib/slides/schema";
import * as clinical from "./templates/clinical";
import * as comparison from "./templates/comparison";
import * as mechanism from "./templates/mechanism";
import * as memory from "./templates/memory";
import * as opening from "./templates/opening";
import * as visual from "./templates/visual";

/** One pure component per template of lib/slides/registry.ts: a template without its component does not compile. */
export const TEMPLATE_COMPONENTS: { [T in SlideTemplateId]: ComponentType<{ slide: SlideOf<T> }> } = {
  hero_cover: opening.HeroCover,
  split_cover: opening.SplitCover,
  section_divider: opening.SectionDivider,
  learning_objectives: opening.LearningObjectives,
  split_big_visual: visual.SplitBigVisual,
  annotated_spotlight: visual.AnnotatedSpotlight,
  visual_zoom_stack: visual.VisualZoomStack,
  atlas_gallery_4: visual.AtlasGallery4,
  dual_compare_visual: comparison.DualCompareVisual,
  normal_vs_pathologic: comparison.NormalVsPathologic,
  trio_cards_visual: comparison.TrioCardsVisual,
  quad_matrix_2x2: comparison.QuadMatrix2x2,
  differential_table: comparison.DifferentialTable,
  timeline_flow: mechanism.TimelineFlow,
  decision_tree: mechanism.DecisionTree,
  cycle_diagram: mechanism.CycleDiagram,
  mechanism_cascade: mechanism.MechanismCascade,
  pyramid_tiers: mechanism.PyramidTiers,
  red_flag_alert: clinical.RedFlagAlert,
  protocol_dosage_table: clinical.ProtocolDosageTable,
  scoring_criteria_grid: clinical.ScoringCriteriaGrid,
  clinical_case_vignette: clinical.ClinicalCaseVignette,
  drug_interaction_card: clinical.DrugInteractionCard,
  galenic_formulation_flow: clinical.GalenicFormulationFlow,
  dental_arch_step_protocol: clinical.DentalArchStepProtocol,
  key_takeaways_grid: memory.KeyTakeawaysGrid,
  mini_qcm_check: memory.MiniQcmCheck,
  mnemonic_anchor: memory.MnemonicAnchor,
};
