import type { DataTable, ReferenceTable, RefusedTable } from "@/Protocols/SqlGuardProtocol.ts";

export type QueryDocsTopic = "tables" | "metrics" | "examples" | "practices" | "failures" | "loading" | "gaps";

export type GetQueryDocsInput = { topic?: QueryDocsTopic };

export type DocumentedTable = DataTable | ReferenceTable;

export type InternalTable = RefusedTable;

export type StoreColumnRow = {
  table_name: string;
  column_name: string;
};

export type QueryDocsDependencies = { readColumns: () => Promise<StoreColumnRow[]> };
