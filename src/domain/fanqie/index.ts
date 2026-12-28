// The Fanqie (serialized novel) pure domain surface.
//
// Zero I/O, zero Host/Client/Application dependencies, and strictly isolated
// from `domain/toutiao`. Re-exports chapter editorial rules, narrative anchors,
// hierarchy flattening, continuity & foreshadow lifecycles, library scoring,
// offline diagnostics, and zero-token related-chapter recall.

export {
  pointAtOffset,
  splitChapterParagraphs,
  type ParagraphSpan,
} from "../shared/anchors.ts";

export {
  reorderImpact,
  reorderImpactCommand,
  relationFlipped,
  planReorder,
  type ChapterOrder,
  type ContinuityEntry,
  type ReorderImpact,
  type ReorderImpactResult,
  type ReorderPlan,
  type TemporalRelation,
} from "./reorder.ts";

export {
  CHAPTER_STATES,
  CHAPTER_TRANSITIONS,
  EDITORIAL_REJECTION_LIMIT,
  DEFAULT_CHAPTER_LENGTH,
  CHAPTER_LENGTH_WARNING_BAND,
  PACING,
  OUTLINE_SECTIONS,
  chapterLengthWarnings,
  assertChapterFinalizable,
  assertChapterTransition,
  settingsAt,
  type ChapterState,
  type SettingFact,
} from "./editorial.ts";

export {
  flattenNovelOrder,
  planTreeChapterMove,
  type ChapterMoveSpec,
  type HierarchyAct,
  type HierarchyChapter,
  type HierarchyVolume,
} from "./hierarchy.ts";

export {
  FORESHADOW_REOPEN_TRANSITIONS,
  FORESHADOW_STATUSES,
  FORESHADOW_TRANSITIONS,
  LORE_CATEGORIES,
  assertForeshadowStatus,
  assertForeshadowTransition,
  detectLoreConflicts,
  mergeFactVersion,
  normalizeLoreCategory,
  revokeKnownCharacter,
  type ChapterOutlineFacts,
  type ForeshadowState,
  type LoreCategoryId,
  type LoreConflictOptions,
  type LoreConflictReport,
  type LoreForeshadowEntry,
  type MergeFactVersionOptions,
} from "./lore.ts";

export {
  TECHNIQUE_CATEGORIES,
  WRITING_STAGE_BINDINGS,
  isTechniqueCategory,
  normalizeStageBindings,
  normalizeTags,
  normalizeTechniqueCategory,
  rankTechniquesForChapter,
  resolveEffectiveMount,
  resolveScopedItems,
  selectNonConflictingTechniques,
  validatePacingLabel,
  validateTechniqueCategory,
  type LibraryMountRule,
  type TechniqueCardForRank,
  type TechniqueCategory,
  type TechniqueMatchResult,
  type TechniqueSelectionResult,
  type WritingStageBinding,
} from "./library.ts";

export {
  AI_SLOP_CATEGORY_WEIGHTS,
  DEFAULT_AI_SLOP_PATTERNS,
  OBSERVATION_DIMENSIONS,
  analyzeEndingHook,
  analyzeParagraphLeadRepetition,
  applyParagraphPatches,
  detectCrossChapterEchoes,
  detectPovLeakHeuristics,
  diagnoseChapterOffline,
  diagnoseGoldenThree,
  diagnoseQualityV2,
  scanAiSlop,
  type AiSlopPattern,
  type AiSlopReport,
  type AiSlopScanConfig,
  type ChapterDiagnosticsReport,
  type GoldenThreeOptions,
  type HiddenFactHint,
  type ParagraphPatchInput,
  type QualityV2Options,
} from "./diagnostics.ts";

export {
  buildLocalProposedBundle,
  cleanRawMaterialText,
  preprocessNonStandardMaterials,
  type ExistingChapterRef,
  type ExistingLoreRef,
  type MaterialPreprocessResult,
  type RawMaterialFileInput,
} from "./material-parser.ts";

export {
  countEntityMentionsWithAliases,
  rankRelatedChapters,
  type ChapterEntityMention,
  type EntityAliasTarget,
  type EntityMentionCountResult,
  type RelatedChapterCandidate,
  type RelatedChapterForeshadow,
  type RelatedChapterMatch,
  type RelatedChaptersInput,
} from "./related-chapters.ts";

export {
  CONTEXT_TUNING_BOUNDS,
  DEFAULT_CONTEXT_TUNING,
  countCustomizedContextFields,
  isDefaultContextTuning,
  normalizeContextTuning,
  type ContextTuningConfig,
  type NumericBound,
} from "./context-tuning.ts";

export {
  CARRIER_LABELS,
  CARRIER_THRESHOLDS,
  CARRIER_TIERS,
  CN_TO_RHYTHM,
  ENTRY_MODES,
  ENTRY_MODE_GUIDANCE,
  ENTRY_MODE_LABELS,
  REGISTER_LABELS,
  REGISTER_TIERS,
  RHYTHM_GUIDANCE,
  RHYTHM_TIERS,
  RHYTHM_TO_CN,
  SEMI_CLASSICAL_CEILING,
  STORY_DRIVERS,
  STORY_DRIVER_LABELS,
  buildBookProfile,
  countFanqie,
  countHan,
  inferRegisterFromGenre,
  isOpeningPhase,
  normalizeEntryMode,
  normalizeRegister,
  normalizeRhythm,
  normalizeStoryDriver,
  parseChapterWords,
  pyRound,
  resolveCarrierTier,
  rhythmToCn,
  semiClassicalCeiling,
  type BookProfile,
  type CarrierThresholds,
  type CarrierTier,
  type ChapterWordBand,
  type EntryMode,
  type RegisterTier,
  type RhythmTier,
  type StoryDriver,
} from "./book-profile.ts";

export {
  EMPTY_FLAVOR_CONTRACT,
  classifyBannedTerms,
  formatFlavorCoreForL1,
  matchFlavorClashes,
  parseFlavorContract,
  splitFlavorTerms,
  type FlavorClashHit,
  type FlavorClashReport,
  type FlavorContract,
} from "./flavor.ts";

export {
  ROLE_KINDS,
  ROLE_VISIBILITY,
  filterHistoricalLines,
  roleVisibility,
  sanitizeCardHeading,
  sanitizeLoreCardForWriter,
  stripActStateContract,
  stripComments,
  stripEmptyBullets,
  stripLabeledBlocks,
  type RoleKind,
  type RoleVisibilityRule,
} from "./visibility.ts";

export {
  buildPrereqGraph,
  checkOutlineStructure,
  checkThreads,
  impactOf,
  isPlaceholder,
  tracePrereqs,
  type BlueprintChapterNode,
  type BlueprintError,
  type BlueprintPlanInfo,
  type PrereqGraph,
  type PrereqWalkResult,
  type ThreadCheckResult,
  type ThreadEntry,
} from "./blueprint.ts";

export {
  estimateCapacity,
  parseCapacityMarkdownTable,
  type CapacityEstimateResult,
  type CapacityRowInput,
  type CapacityRowKind,
  type CapacitySpanSummary,
  type CapacityVolumeBreakdown,
} from "./capacity.ts";

export {
  AI_COLLAPSED_NAMES,
  AI_TONE_PATTERNS,
  ENDING_AI_RE,
  FIRST_ORDER_PATTERNS,
  FOURTH_WALL_RE,
  HYGIENE_CODE_GUIDES,
  SECOND_ORDER_CLICHES,
  SEMI_CLASSICAL_TERMS,
  type HygieneCode,
  type HygieneCodeGuide,
  type MechanicalCode,
  type NamedPattern,
} from "./hygiene/rules.ts";

export {
  probeSyntaxAndLedger,
  type SyntaxProbeHit,
  type SyntaxProbeMetrics,
  type SyntaxProbeResult,
} from "./hygiene/syntax.ts";

export {
  inspectChapterHygiene,
  inspectCrossChapterHygiene,
  type ChapterHygieneReport,
  type HygieneFinding,
  type HygieneRhythmMetrics,
  type InspectHygieneOptions,
} from "./hygiene/inspect.ts";

export {
  inspectSeams,
  type ChapterSeamReport,
  type SeamChapterInput,
} from "./hygiene/seams.ts";

export {
  auditTitles,
  type TitleAuditEntry,
  type TitleAuditReport,
  type TitlePairMatch,
} from "./hygiene/titles.ts";

