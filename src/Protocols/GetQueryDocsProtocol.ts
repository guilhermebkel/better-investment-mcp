import type { DataTable } from "@/Protocols/SqlGuardProtocol.ts";

export type QueryDocsTopic = "tables" | "metrics" | "examples" | "practices" | "failures" | "loading" | "gaps";

export type GetQueryDocsInput = { topic?: QueryDocsTopic };

export type DocumentedTable = DataTable | "asset_coverage" | "load_runs" | "load_files";

export type InternalTable = "schema_version" | "chunk_search" | "pt_stopwords";

export type StoreColumnRow = {
  table_name: string;
  column_name: string;
};

export type QueryDocsDependencies = { readColumns: () => Promise<StoreColumnRow[]> };
