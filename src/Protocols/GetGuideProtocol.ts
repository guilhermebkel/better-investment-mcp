import type { DataTable, ReferenceTable, RefusedTable } from "@/Protocols/SqlGuardProtocol.ts";

export type GuideTopic = "overview" | "tables" | "metrics" | "sql" | "search" | "sources" | "analysis" | "fre" | "limits" | "derived";

export type GetGuideInput = { topic: GuideTopic };

export type StaticGuideTopic = Exclude<GuideTopic, "tables" | "metrics">;

export type DocumentedTable = DataTable | ReferenceTable;

export type InternalTable = RefusedTable;

export type StoreColumnRow = {
  table_name: string;
  column_name: string;
};

export type GuideDependencies = { readColumns: () => Promise<StoreColumnRow[]> };
