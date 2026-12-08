import type { GuideTopic, StoreColumnRow, StaticGuideTopic } from "@/Protocols/GetGuideProtocol.ts";
import { ANALYSIS_GUIDE } from "@/Guides/AnalysisGuide.ts";
import { DERIVED_GUIDE } from "@/Guides/DerivedGuide.ts";
import { FRE_GUIDE } from "@/Guides/FreGuide.ts";
import { LIMITS_GUIDE } from "@/Guides/LimitsGuide.ts";
import { OVERVIEW_GUIDE } from "@/Guides/OverviewGuide.ts";
import { SEARCH_GUIDE } from "@/Guides/SearchGuide.ts";
import { SOURCES_GUIDE } from "@/Guides/SourcesGuide.ts";
import { SQL_GUIDE } from "@/Guides/SqlGuide.ts";
import { StoreGuideService } from "@/Services/StoreGuideService.ts";

export class GuideTexts {
  // Why: a guide is read by the model in one call, so its size is bounded here and checked by a test; the tables and metrics topics are built from code and are bounded by the same ceiling.
  static readonly MAX_CHARS = 10000;

  static readonly topicToText: Record<StaticGuideTopic, string> = {
    overview: OVERVIEW_GUIDE,
    sql: SQL_GUIDE,
    search: SEARCH_GUIDE,
    sources: SOURCES_GUIDE,
    analysis: ANALYSIS_GUIDE,
    fre: FRE_GUIDE,
    limits: LIMITS_GUIDE,
    derived: DERIVED_GUIDE,
  };

  // Why: the tables topic lists the store's columns, so every builder takes them; the static topics ignore them.
  static readonly topicToBuilder: Record<GuideTopic, (columns: StoreColumnRow[]) => string> = {
    tables: (columns) => StoreGuideService.buildTables(columns),
    metrics: () => StoreGuideService.buildMetrics(),
    overview: () => GuideTexts.topicToText.overview,
    sql: () => GuideTexts.topicToText.sql,
    search: () => GuideTexts.topicToText.search,
    sources: () => GuideTexts.topicToText.sources,
    analysis: () => GuideTexts.topicToText.analysis,
    fre: () => GuideTexts.topicToText.fre,
    limits: () => GuideTexts.topicToText.limits,
    derived: () => GuideTexts.topicToText.derived,
  };

  static build(topic: GuideTopic, columns: StoreColumnRow[] = []): string {
    return GuideTexts.topicToBuilder[topic](columns);
  }
}
