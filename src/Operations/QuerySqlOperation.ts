import type { OperationAnnotations, OperationData, OperationPort, OperationResult } from "@/Protocols/OperationProtocol.ts";
import type { LoadedEntry } from "@/Protocols/LoaderProtocol.ts";
import type { QuerySqlDependencies, QuerySqlInput } from "@/Protocols/QuerySqlProtocol.ts";
import { QuerySqlInputSchema } from "@/Schemas/QuerySqlSchema.ts";
import type { OutputLimitResult } from "@/Protocols/OutputLimitProtocol.ts";
import type { LoadJob, LoadJobRegistry } from "@/Protocols/LoadJobProtocol.ts";
import { LoadJobService } from "@/Services/LoadJobService.ts";
import { KeyHintService } from "@/Services/KeyHintService.ts";
import { OutputLimitService } from "@/Services/OutputLimitService.ts";
import { DERIVED_FROM_CVM_UNIT, DerivedMetricService, PROVISIONAL_FALLBACK_NOTE } from "@/Services/DerivedMetricService.ts";
import { MetricCatalogService } from "@/Services/MetricCatalogService.ts";
import type { DatabasePort } from "@/Protocols/DatabaseProtocol.ts";
import type { Constraint, DataTable } from "@/Protocols/SqlGuardProtocol.ts";

const VENDOR_KEYS: ReadonlySet<"source" | "isFallback"> = new Set(["source", "isFallback"]);
const USABLE_STATUSES: ReadonlySet<LoadedEntry["status"]> = new Set<LoadedEntry["status"]>(["loaded", "fresh"]);

const convertValue = (value: unknown): unknown => {
  // Why: the agent's JSON cannot hold a bigint, so counts that DuckDB returns as bigint become numbers.
  return typeof value === "bigint" ? Number(value) : value;
};
const convertRow = (row: Record<string, unknown>): Record<string, unknown> => {
  return Object.fromEntries(Object.entries(row).map(([name, value]) => [name, convertValue(value)]));
};

export class QuerySqlOperation implements OperationPort<QuerySqlInput> {
  static readonly NAME = "querySql";
  static readonly RETRY_AFTER_SECONDS = LoadJobService.RETRY_AFTER_SECONDS;
  static readonly DESCRIPTION = "Read-only. Runs one SELECT over the server's tables and returns the rows. "
    + "Every asset table in the query needs a WHERE filter on asset_id (market:asset_type:code), compared with = or IN "
    + "and literal values; a query without them is refused with the filter to add. Output is limited to "
    + `${OutputLimitService.DEFAULT_LIMITS.maxRows} rows and ${OutputLimitService.DEFAULT_LIMITS.maxChars} characters, `
    + "and a cut is reported. "
    + "The tables, the metrics and the refusals are in get_guide. "
    + "Returns an error when the query is refused or fails.";

  readonly name = QuerySqlOperation.NAME;
  readonly description = QuerySqlOperation.DESCRIPTION;
  readonly annotations: OperationAnnotations = {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: true,
    destructiveHint: false,
  };

  readonly inputSchema = QuerySqlInputSchema;

  private readonly dependencies: QuerySqlDependencies;
  private readonly jobs: LoadJobRegistry;
  private readonly backgroundAfterMs: number;

  constructor(dependencies: QuerySqlDependencies) {
    this.dependencies = dependencies;
    this.jobs = dependencies.jobs ?? new LoadJobService(dependencies.loader);
    this.backgroundAfterMs = dependencies.backgroundAfterMs ?? LoadJobService.DEFAULT_BACKGROUND_AFTER_MS;
  }

  async execute(input: QuerySqlInput): Promise<OperationResult> {
    const verdict = await this.dependencies.guard.checkSql(input.sql);
    if (!verdict.isAccepted) {
      return { isError: true, message: verdict.message };
    }
    if (QuerySqlOperation.USES_SEARCH.test(input.sql) && this.dependencies.ensureSearchIndex !== undefined) {
      const problem = await this.dependencies.ensureSearchIndex();
      if (problem !== undefined) {
        return { isError: true, message: `The query failed: ${problem}` };
      }
    }
    const job = this.jobs.start(verdict.requirements);
    const isSettled = await LoadJobService.waitUpTo(job, this.backgroundAfterMs);
    if (isSettled && job.state === "failed") {
      throw new Error(job.error ?? "the load failed");
    }
    const loaded = isSettled ? job.entries ?? [] : [];
    const reader = await this.dependencies.openReader();
    let rows: Record<string, unknown>[];
    let keyHints: string[];
    let hasDerived: boolean;
    let hasUnknownAsset: boolean;
    try {
      rows = await reader.readRows(input.sql);
      hasDerived = await QuerySqlOperation.hasDerivedRows(reader, rows, verdict.filters);
      // Why: a partial answer (a load still pending) does not say that a key or a derived metric is wrong; the hints wait for the complete answer.
      const keyHinter = new KeyHintService(reader);
      keyHints = await keyHinter.explain(verdict.filters, { isLoadPending: !isSettled });
      if (rows.length === 0 && isSettled) {
        keyHints = [...keyHints, ...KeyHintService.explainEmpty(verdict.filters)];
      }
      hasUnknownAsset = rows.length === 0 && (await keyHinter.findUnknownAssetIds(verdict.filters)).length > 0;
    } catch (error) {
      return { isError: true, message: `The query failed: ${QuerySqlOperation.describeError(error)}` };
    } finally {
      reader.close();
    }
    const isReadingEventsOnly = verdict.requirements.length > 0
      && verdict.requirements.every((requirement) => QuerySqlOperation.EVENT_TABLES.includes(requirement.table));
    const metrics = QuerySqlOperation.filterValues(verdict.filters, "metric");
    const pending = isSettled ? undefined : job;
    const state = { pending, keyHints, hasDerived, hasUnknownAsset, isReadingEventsOnly, metrics };
    return QuerySqlOperation.answer(input.sql, rows, loaded, state);
  }

  private static answer(
    sql: string,
    rows: Record<string, unknown>[],
    loaded: LoadedEntry[],
    state: {
      pending: LoadJob | undefined;
      keyHints: string[];
      hasDerived: boolean;
      hasUnknownAsset: boolean;
      isReadingEventsOnly: boolean;
      metrics: string[];
    },
  ): OperationResult {
    const { pending, keyHints, hasDerived, hasUnknownAsset, isReadingEventsOnly, metrics } = state;
    // Why: "no events in that period" is a plausible reason only for an empty event table with no other explanation; for a metric name or a key that is unknown, the hint is the reason.
    const shouldShowEmptyNote = rows.length === 0 && isReadingEventsOnly && keyHints.length === 0;
    const plainRows = rows.map(convertRow);
    // Why: the rows are in the text, which every client shows; the structured content carries only the counts and the report, so the rows are not sent twice.
    const limited = new OutputLimitService().limit(plainRows.map((row) => JSON.stringify(row)));
    const structuredResult: OperationData = {
      ...(pending === undefined
        ? {}
        : { loadingId: pending.id, retryAfterSeconds: QuerySqlOperation.RETRY_AFTER_SECONDS }),
      returnedRows: limited.returnedRows,
      truncated: limited.isTruncated,
      remainingRows: limited.remainingRows,
      remainingChars: limited.remainingChars,
      loaded: loaded.map((entry) => QuerySqlOperation.removeVendorKeys(entry)),
    };
    const message = [
      QuerySqlOperation.describePending(pending, rows.length),
      QuerySqlOperation.describeRows(rows.length, limited.returnedRows, loaded),
      QuerySqlOperation.describePeriodicity(rows.length, loaded),
      // Why: the period a load wrote for an unknown asset would read as if the asset exists, so it is left out when the hint says the asset is unknown.
      hasUnknownAsset ? "" : QuerySqlOperation.describePeriods(loaded, shouldShowEmptyNote),
      QuerySqlOperation.describeScans(loaded),
      QuerySqlOperation.describeIndexFailures(loaded),
      QuerySqlOperation.describeDerivedFundamentals(loaded, hasDerived, metrics),
      QuerySqlOperation.describeFundTables(sql, rows.length),
      keyHints.map((hint) => ` ${hint}`).join(""),
      QuerySqlOperation.describeCut(limited),
    ].join("");
    return { isError: false, message: `${message}\n${limited.text}`, structuredResult };
  }

  private static removeVendorKeys(entry: LoadedEntry): Record<string, unknown> {
    // Why: the answer never names the vendor that served a load, nor whether a fallback did; that is kept in load_runs.
    return Object.fromEntries(Object.entries(entry).filter(([key]) => !VENDOR_KEYS.has(key as "source")));
  }

  private static describePending(pending: LoadJob | undefined, rowCount: number): string {
    if (pending === undefined) {
      return "";
    }
    const retry = `Run the same query again after ${QuerySqlOperation.RETRY_AFTER_SECONDS} seconds, and repeat until no load is still running; then answer from its complete rows. `;
    // Why: a row set answered while a load runs can be incomplete, so the answer says so and gives the id to follow; with no row yet, it says that no row was found.
    if (rowCount === 0) {
      return `No rows were found yet while a load is still running in the background (id ${pending.id}) for ${LoadJobService.describe(pending)}; they may be incomplete. ${retry}`;
    }
    return `A load is still running in the background (id ${pending.id}) for ${LoadJobService.describe(pending)}. `
      + `The rows below are the ones already stored, so they may be incomplete. ${retry}`;
  }

  private static describeRows(rowCount: number, returnedRows: number, loaded: LoadedEntry[]): string {
    const unloaded = loaded.filter((entry) => entry.status === "failed");
    if (rowCount > 0) {
      return `${returnedRows} rows.`;
    }
    if (unloaded.length > 0) {
      // Why: an empty answer for an asset that failed to load says so, so the agent does not read it as "no data".
      const causes = unloaded.map((entry) => entry.error ?? "unknown error").join("; ");
      return `No rows. Some assets were not loaded: ${causes}. Check loaded for each asset.`;
    }
    const isIndexed = loaded.some((entry) => entry.category === "documents" && QuerySqlOperation.isUsable(entry.status));
    // Why: a document that was indexed and has no match is not the same as a document that was not loaded.
    return isIndexed ? "0 rows. The filing was indexed, and no row matches the query." : "0 rows.";
  }

  private static describePeriodicity(rowCount: number, loaded: LoadedEntry[]): string {
    const [periodicity] = loaded.flatMap((entry) => (entry.periodicity === undefined ? [] : [entry.periodicity]));
    // Why: an empty month of a table published quarterly or yearly is explained with its periodicity, so it is not read as missing data (issue #28, AC9).
    return rowCount === 0 && periodicity !== undefined ? ` Published periodicity: ${periodicity}.` : "";
  }

  private static readonly USES_SEARCH = /\bsearch_chunks\s*\(/iu;

  static describeError(error: unknown): string {
    const text = error instanceof Error ? error.message : "unknown error";
    // Why: search_chunks is a macro over the full-text index, which a rebuild drops and creates again; while it is missing DuckDB's catalog error is named here, with the way back.
    if (text.includes("search_chunks") && text.includes("does not exist")) {
      return "search_chunks is not available: the full-text index is not built. A load of documents builds it; run the query again once that load has finished.";
    }
    return text;
  }

  private static isLoaded(entry: LoadedEntry): boolean {
    return entry.status !== "failed";
  }

  private static readonly EVENT_TABLES: readonly DataTable[] = ["asset_dividends", "asset_splits"];

  private static describePeriods(loaded: LoadedEntry[], shouldShowEmptyNote: boolean): string {
    // Why: a failed load was not read, so its period is not a period the answer can say was loaded.
    const windows = [...new Set(loaded.flatMap((entry) => {
      if (entry.requestedPeriod === undefined || !QuerySqlOperation.isLoaded(entry)) {
        return [];
      }
      return [`${entry.requestedPeriod.from} to ${entry.requestedPeriod.to}`];
    }))];
    if (windows.length === 0) {
      return "";
    }
    // Why: an empty event table for a loaded period is read as a gap unless the answer says the table may have no events in that period.
    const emptyNote = shouldShowEmptyNote ? " The table may have no events in that period." : "";
    return ` Reference period loaded: ${windows.join(", ")}. Each row keeps its version (version); the latest version of each row is kept.${emptyNote}`;
  }

  private static isUsable(status: LoadedEntry["status"]): boolean {
    return USABLE_STATUSES.has(status);
  }

  private static describeFundTables(sql: string, rowCount: number): string {
    // Why: asset_attribute and asset_holdings hold fund data only; an empty answer for a stock from them is a wrong table, not missing data.
    const isFundTableQuery = /\basset_(attribute|holdings)\b/u.test(sql);
    if (rowCount > 0 || !isFundTableQuery || sql.includes("BR:fund:")) {
      return "";
    }
    return " asset_attribute and asset_holdings hold fund data only; for a stock or an FII, read the asset table instead.";
  }

  private static describeCut(limited: OutputLimitResult): string {
    if (!limited.isTruncated) {
      return "";
    }
    return ` The answer was cut: ${limited.remainingRows} rows and ${limited.remainingChars} characters were left out. Narrow the query to get the rest.`;
  }

  private static describeScans(loaded: LoadedEntry[]): string {
    const pagesWithoutText = loaded.reduce((total, entry) => total + (entry.pagesWithoutText ?? 0), 0);
    const skipped = loaded.reduce((total, entry) => total + (entry.skippedAttachments ?? 0), 0);
    const pages = pagesWithoutText > 0 ? ` ${pagesWithoutText} pages had no text, even after OCR (OCR needs ocrmypdf and tesseract with the por language).` : "";
    // Why: an attachment of the notes that is not a readable PDF is skipped, and the answer says so (issue #61, S31).
    const attachments = skipped > 0 ? ` ${skipped} attachment(s) of the notes were not a readable PDF and were skipped.` : "";
    return `${pages}${attachments}`;
  }

  private static describeDerivedFundamentals(loaded: LoadedEntry[], hasDerived: boolean, metrics: string[]): string {
    // Why: a fundamental computed from the CVM statements carries the same name as StatusInvest's, so the answer says when its rows are in the answer (ADR 0055, which amends ADR 0020); the rows decide, not only the load of this call, because a later read of a cached fallback row has no load.
    const isFromLoad = loaded.some((entry) => entry.isDerivedFromCvm === true);
    if (!isFromLoad && !hasDerived) {
      return "";
    }
    const origin = isFromLoad
      ? "Some fundamental.* rows were computed from the CVM statements, because StatusInvest did not answer for this asset (unit derived_from_cvm)."
      : "Some fundamental.* rows in this answer were computed from the CVM statements, because StatusInvest did not answer for their asset (unit derived_from_cvm).";
    return ` ${origin} They follow StatusInvest's formulas for the names in get_guide topic metrics; a bank or an insurer gets none. `
      + `${PROVISIONAL_FALLBACK_NOTE} An answer can hold rows of both units, so read the unit column before you compare them.`
      + QuerySqlOperation.describeFallbackWarning(loaded)
      + QuerySqlOperation.describeNamesOutsideFallback(metrics);
  }

  private static describeFallbackWarning(loaded: LoadedEntry[]): string {
    // Why: the StatusInvest failure is kept on the entry as a warning, and the answer names it, so the agent sees why the fallback ran.
    const [warning] = loaded.flatMap((entry) => (entry.warning === undefined ? [] : [entry.warning]));
    return warning === undefined ? "" : ` StatusInvest did not answer for this asset: ${warning}.`;
  }

  private static describeNamesOutsideFallback(metrics: string[]): string {
    // Why: a name the fallback does not compute has no value from the CVM statements, so a row of it in the answer, or a query for it with no row, comes from StatusInvest only; the answer says so, whether or not other rows came back.
    const outside = metrics
      .filter((metric) => metric.startsWith(MetricCatalogService.FUNDAMENTAL_PREFIX))
      .map((metric) => metric.slice(MetricCatalogService.FUNDAMENTAL_PREFIX.length))
      .filter((name) => !DerivedMetricService.isFallbackFundamentalName(name));
    const uniqueOutside = [...new Set(outside)];
    if (uniqueOutside.length === 0) {
      return "";
    }
    const names = uniqueOutside.map((name) => `'${MetricCatalogService.FUNDAMENTAL_PREFIX}${name}'`).join(", ");
    const isOne = uniqueOutside.length === 1;
    return ` ${names} ${isOne ? "is" : "are"} not computed from the CVM statements, so ${isOne ? "its value does not" : "their values do not"} come from the fallback: `
      + `${isOne ? "it comes" : "they come"} only from StatusInvest, which did not answer for this asset.`;
  }

  private static async hasDerivedRows(
    reader: DatabasePort,
    rows: Record<string, unknown>[],
    filters: readonly Constraint[],
  ): Promise<boolean> {
    // Why: a query that selects unit is answered from its rows; one that does not is checked in asset_metrics for the assets and fundamental metrics its filters name, which costs one lookup and needs no row of the answer to name them.
    if (rows.length === 0) {
      return false;
    }
    if (rows.some((row) => "unit" in row)) {
      return rows.some((row) => row.unit === DERIVED_FROM_CVM_UNIT);
    }
    const assets = QuerySqlOperation.filterValues(filters, "asset_id");
    const metrics = QuerySqlOperation.filterValues(filters, "metric")
      .filter((metric) => metric.startsWith(MetricCatalogService.FUNDAMENTAL_PREFIX));
    if (assets.length === 0 || metrics.length === 0) {
      return false;
    }
    const assetMarks = QuerySqlOperation.buildPlaceholders(assets.length);
    const metricMarks = QuerySqlOperation.buildPlaceholders(metrics.length);
    const sql = `SELECT 1 AS found FROM asset_metrics WHERE unit = ? AND asset_id IN (${assetMarks}) AND metric IN (${metricMarks}) LIMIT 1`;
    const found = await reader.readRows(sql, [DERIVED_FROM_CVM_UNIT, ...assets, ...metrics]);
    return found.length > 0;
  }

  private static filterValues(filters: readonly Constraint[], column: string): string[] {
    return filters.filter((constraint) => constraint.column === column).flatMap((constraint) => constraint.values);
  }

  private static buildPlaceholders(count: number): string {
    return Array.from({ length: count }, () => "?").join(", ");
  }

  private static describeIndexFailures(loaded: LoadedEntry[]): string {
    const [firstFailure] = loaded.flatMap((entry) => (entry.indexError === undefined ? [] : [entry.indexError]));
    return firstFailure === undefined ? "" : ` The search index was not rebuilt, so search_chunks may be out of date: ${firstFailure}`;
  }
}
