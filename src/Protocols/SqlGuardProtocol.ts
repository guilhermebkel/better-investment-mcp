import type { CacheCategory } from "@/Protocols/CacheProtocol.ts";
import type { PeriodBounds, PeriodConstraint } from "@/Protocols/PeriodProtocol.ts";
import type { AssetIdParts } from "@/Protocols/AssetIdProtocol.ts";

export type DataTable
  = "asset"
    | "asset_attribute"
    | "asset_quotes"
    | "asset_dividends"
    | "asset_splits"
    | "asset_metrics"
    | "asset_expectations"
    | "asset_holdings"
    | "asset_filings"
    | "asset_filing_items"
    | "asset_filing_chunks"
    | "asset_proceedings"
    | "asset_complaints"
    | "asset_news"
    | "asset_sanctions";

export type ReferenceTable = "asset_coverage" | "load_runs" | "load_files" | "pt_stopwords" | "schema_version";

export type RefusedTable = "chunk_search";

export type Requirement = {
  table: DataTable;
  category: CacheCategory;
  market: string;
  ticker: string;
  assetType?: string;
  filingId?: string;
  filingType?: string;
  period?: PeriodBounds;
};

export type GuardAccepted = {
  isAccepted: true;
  requirements: Requirement[];
  filters: Constraint[];
};

export type GuardRefused = {
  isAccepted: false;
  message: string;
};

export type GuardVerdict = GuardAccepted | GuardRefused;

export type SqlGuardPort = { checkSql(sql: string): Promise<GuardVerdict> };

export type Constraint = {
  qualifier?: string;
  column: string;
  values: string[];
};

export type ColumnRef = {
  qualifier?: string;
  column: string;
};

export type TableRef = {
  table: string;
  name: string;
};

export type RefCheck = {
  problems: string[];
  requirements: Requirement[];
};

export type SelectCheck = RefCheck & { filters: Constraint[] };

export type FromReading = {
  refs: TableRef[];
  joinConditions: unknown[];
  problems: string[];
  constraints: Constraint[];
};

export type TableFilters = {
  columns: readonly string[];
  anyOf: readonly string[];
};

export type ConditionType = "CONJUNCTION_AND" | "CONJUNCTION_OR" | "COMPARE_EQUAL" | "COMPARE_IN";

export type ConditionReader = (node: unknown, children: unknown[]) => Constraint[];

export type FilingSelector = {
  filingId?: string;
  filingType?: string;
};

export type MacroReading = {
  problems: string[];
  constraints: Constraint[];
};

export type RefScope = {
  isSingleRef: boolean;
  constraints: Constraint[];
  periodConstraints: PeriodConstraint[];
};

export type NodeShape = {
  type: unknown;
  children: unknown[];
};

export type AssetReading = {
  parts: AssetIdParts[];
  invalid: string[];
};

export type CategoryReading = {
  categories: CacheCategory[];
  problems: string[];
};

export type CategoryReader = (readValues: (column: string) => string[] | undefined) => CategoryReading;

export type MetricGroup = "statement" | "derived" | "fundamental" | "fii" | "fund" | "macro" | "treasury" | "fx" | "sector" | "index" | "banking";

export type SearchMode = "text";
