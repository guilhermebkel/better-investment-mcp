import type { CvmFilingKind } from "@/Protocols/CvmProtocol.ts";
import type { DatabasePort } from "@/Protocols/DatabaseProtocol.ts";
import type { DisclosureDocumentType } from "@/Protocols/DocumentTypeProtocol.ts";
import type { GuideTopic } from "@/Protocols/GetGuideProtocol.ts";
import type { RemovedDerivedMetric } from "@/Protocols/DerivedMetricProtocol.ts";
import type { KeyColumn, KeyPair } from "@/Protocols/KeyHintProtocol.ts";
import type { Constraint } from "@/Protocols/SqlGuardProtocol.ts";
import { DerivedMetricService } from "@/Services/DerivedMetricService.ts";
import { FreItemCatalogService } from "@/Services/FreItemCatalogService.ts";
import { MetricCatalogService } from "@/Services/MetricCatalogService.ts";

export class KeyHintService {
  // Why: the document types a query can filter by; the query docs list them from here, so a new type is named in one place.
  static readonly DOCUMENT_TYPES: readonly (CvmFilingKind | DisclosureDocumentType)[] = [
    "itr", "dfp", "fre", "sustainability", "material_fact", "management_report", "other", "vlmo", "cgvn",
  ];

  static readonly LOAD_FILLED_COLUMNS: readonly KeyColumn[] = ["asset_id", "metric", "item", "section", "filing_id"];
  static readonly MAX_SUGGESTIONS = 5;
  // Why: a hint is built for each unknown key, and each one reads the stored names; a query with many unknown keys gets the first five.
  static readonly MAX_HINTS = 5;
  static readonly MAX_VALUE_CHARS = 100;

  static readonly COLUMN_TO_FORM: Readonly<Record<KeyColumn, string>> = {
    metric: "A metric is group.name, for example fundamental.roe, statement.dre_con.3_01, fii.net_worth or macro.value.",
    document_type: "A document_type is the kind of filing, for example fre, itr, dfp or material_fact.",
    item: "An item is CVM's item number as CVM writes it, for example 4.1 or 8.20.",
    section: "A section is the tag and the label of a chunk: <tag> <label>, for example FatoresRisco 4.1 - Descrição dos fatores de risco.",
    filing_id: "A filing_id is fre:BR:stock:<code>:<ID_DOC> for a reference form, or a filing_id listed in asset_filings.",
    asset_id: "An asset_id is market:asset_type:code, for example BR:stock:PETR4.",
  };

  // Why: the guide topic that lists the values of each key; the FRE items by section are in topic fre, which the tables topic names.
  static readonly COLUMN_TO_DOC_TOPIC: Readonly<Record<KeyColumn, GuideTopic>> = {
    metric: "metrics",
    document_type: "tables",
    asset_id: "tables",
    item: "tables",
    section: "tables",
    filing_id: "tables",
  };

  // Why: a key in this list is known whatever the store holds, because a load may not have written it yet.
  static readonly COLUMN_TO_STATIC_KEYS: Readonly<Partial<Record<KeyColumn, readonly string[]>>> = {
    metric: MetricCatalogService.getKnownNames(),
    document_type: KeyHintService.DOCUMENT_TYPES,
  };

  // Why: a key is first looked up with one filter that stops at the first row; the list of stored names is read only for a key that is not found.
  // Why: an asset_id is looked up in every table that has the column (a filing, a chunk, a quote, a dividend...), so a key of a ticker with filings only is known; the tables are read from the schema each time, so a table added later is covered without a list here.
  // Why: a load run and the coverage view name an asset whether or not the vendor had any data for it (a load of an unknown ticker writes its run), so they are no proof that the asset exists; only the data tables are.
  static readonly NOT_ASSET_DATA_TABLES: readonly ("asset_coverage" | "load_runs")[] = ["asset_coverage", "load_runs"];
  static readonly ASSET_ID_TABLES_SQL = KeyHintService.buildAssetIdTablesSql();

  private static buildAssetIdTablesSql(): string {
    const excluded = KeyHintService.NOT_ASSET_DATA_TABLES.map((table) => `'${table}'`).join(", ");
    return "SELECT table_name AS name FROM information_schema.columns WHERE column_name = 'asset_id' AND table_schema = 'main' "
      + `AND table_name NOT IN (${excluded}) GROUP BY table_name ORDER BY table_name`;
  }

  static readonly COLUMN_TO_LOOKUP_SQL: Readonly<Record<Exclude<KeyColumn, "asset_id">, string>> = {
    metric: "SELECT 1 AS found FROM asset_metrics WHERE metric = ? LIMIT 1",
    document_type: "SELECT 1 AS found FROM asset_filings WHERE document_type = ? LIMIT 1",
    item: "SELECT 1 AS found FROM asset_filing_chunks WHERE item = ? LIMIT 1",
    section: "SELECT 1 AS found FROM asset_filing_chunks WHERE section = ? LIMIT 1",
    filing_id: "SELECT 1 AS found FROM asset_filings WHERE filing_id = ? LIMIT 1",
  };

  static readonly COLUMN_TO_STORED_SQL: Readonly<Record<Exclude<KeyColumn, "asset_id">, string>> = {
    metric: "SELECT DISTINCT metric AS key FROM asset_metrics",
    document_type: "SELECT DISTINCT document_type AS key FROM asset_filings",
    item: "SELECT DISTINCT item AS key FROM asset_filing_chunks WHERE item IS NOT NULL",
    section: "SELECT DISTINCT section AS key FROM asset_filing_chunks WHERE section IS NOT NULL",
    filing_id: "SELECT DISTINCT filing_id AS key FROM asset_filings",
  };

  private readonly reader: DatabasePort;

  constructor(reader: DatabasePort) {
    this.reader = reader;
  }

  async findUnknownAssetIds(filters: readonly Constraint[]): Promise<string[]> {
    const pairs = KeyHintService.readPairs(filters).filter((pair) => pair.column === "asset_id");
    // Why: an answer that is empty for an asset the store does not know is explained by the hint, so the answer does not say that a period was loaded for it.
    const verdicts = await Promise.all(pairs.map(async (pair) => ({ pair, isKnown: await this.isKnown(pair) })));
    return verdicts.filter((verdict) => !verdict.isKnown).map((verdict) => verdict.pair.value);
  }

  async explain(filters: readonly Constraint[], options: { isLoadPending?: boolean } = {}): Promise<string[]> {
    // Why: while a load runs, a key it still fills (an asset, a metric, an item...) may be missing from the store only because the load has not written it yet; no hint is given for it then, and a key with a fixed list is still checked.
    const pairs = KeyHintService.readPairs(filters)
      .filter((pair) => options.isLoadPending !== true || !KeyHintService.LOAD_FILLED_COLUMNS.includes(pair.column));
    const verdicts = await Promise.all(pairs.map(async (pair) => ({ pair, isKnown: await this.isKnown(pair) })));
    const unknown = verdicts
      .filter((verdict) => !verdict.isKnown)
      .map((verdict) => verdict.pair)
      .slice(0, KeyHintService.MAX_HINTS);
    return Promise.all(unknown.map(async (pair) => this.describe(pair)));
  }

  static explainEmpty(filters: readonly Constraint[]): string[] {
    const names = filters
      .filter((constraint) => constraint.column === "metric")
      .flatMap((constraint) => constraint.values);
    const derived = names.filter((value) => KeyHintService.isDerivedName(value));
    const growth = names.filter((value) => KeyHintService.isGrowthName(value));
    const catalog = names.filter(
      (value) => MetricCatalogService.isFundamentalName(value) && !KeyHintService.isGrowthName(value),
    );
    const asset = KeyHintService.readAsset(filters);
    const items = filters
      .filter((constraint) => constraint.column === "item")
      .flatMap((constraint) => constraint.values)
      .filter((value) => FreItemCatalogService.isItem(value));
    return [
      ...(derived.length === 0 ? [] : [KeyHintService.describeEmpty(derived)]),
      ...(growth.length === 0 ? [] : [KeyHintService.describeGrowthEmpty(growth)]),
      ...(catalog.length === 0 ? [] : [KeyHintService.describeCatalogEmpty(catalog, asset)]),
      ...(items.length === 0 ? [] : [KeyHintService.describeCatalogItemEmpty(items, filters)]),
    ];
  }

  private static describeCatalogItemEmpty(items: readonly string[], filters: readonly Constraint[]): string {
    // Why: an item of the FRE catalog with no chunk is valid; CVM does not send the PDF of some items, so the answer names the table that may hold the item's data and the query that lists its sections.
    const itemNames = [...new Set(items)].map((item) => `'${item}'`).join(", ");
    const asset = KeyHintService.readFirstValue(filters, "asset_id", "<asset_id>");
    const filing = KeyHintService.readFirstValue(filters, "filing_id", "<filing_id>");
    return `The FRE item ${itemNames} is valid, but this filing has no text for it: CVM does not send the PDF of some items, so no chunk holds it. `
      + "Its structured data may be in asset_filing_items. To list the sections of the filing, run "
      + `SELECT section, count(*) FROM asset_filing_items WHERE asset_id = '${asset}' AND filing_id = '${filing}' GROUP BY section, `
      + "then read the row_json of the section you need.";
  }

  private static readFirstValue(filters: readonly Constraint[], column: string, placeholder: string): string {
    const values = filters
      .filter((constraint) => constraint.column === column)
      .flatMap((constraint) => constraint.values);
    return values[0] ?? placeholder;
  }

  private static describeCatalogEmpty(names: readonly string[], asset: string): string {
    // Why: a fundamental of the StatusInvest catalog with no row is a known name, so the answer says there is no row for this asset and period, not that the name is unknown; the CVM fallback fills only some names and no financial company, so the answer names StatusInvest as the source of a bank or an insurer.
    const noRows = names.map((name) => KeyHintService.describeNoRow(name, asset)).join(" ");
    return `${noRows} `
      + "The fundamentals come from StatusInvest. The CVM fallback (derived_from_cvm rows) fills only some of them, and it does not cover financial companies such as banks and insurers: for those, StatusInvest is the source. "
      + "For the names and their units, call get_guide with topic \"metrics\".";
  }

  private static describeNoRow(name: string, asset: string): string {
    return `no row of '${name}' for ${asset} in this period.`;
  }

  private static readAsset(filters: readonly Constraint[]): string {
    const values = filters
      .filter((constraint) => constraint.column === "asset_id")
      .flatMap((constraint) => constraint.values);
    return values[0] === undefined ? "the asset" : `'${values[0]}'`;
  }

  private static describeEmpty(names: readonly string[]): string {
    // Why: a derived metric has no row when the statement lines it is computed from are not loaded, or the company files other lines (a bank or an insurer); the answer then says so, from the name alone.
    return `${KeyHintService.formatNames(names)} gave no row for this asset and period. A derived metric is computed from the statement lines of the company; `
      + "it is empty when those lines are not loaded, or when the company files other lines (a bank or an insurer; use fundamental.* for them). "
      + "For the names and the lines to read instead, call get_guide with topic \"metrics\".";
  }

  private static describeGrowthEmpty(names: readonly string[]): string {
    // Why: a five-year growth needs the statements of the year asked and of the five years before it; the default period holds three years, so the first years of a growth have no row until the period asks for the earlier year.
    return `${KeyHintService.formatNames(names)} gave no row for this asset and period. A five-year growth needs six years of statements: `
      + "the year asked and the five before it, and the default period holds only three years. "
      + "Ask for the earlier year with a filter on reference_time_start, for example reference_time_start >= '2019-01-01'; the load then reads the statements from there.";
  }

  private static formatNames(names: readonly string[]): string {
    return [...new Set(names)].slice(0, KeyHintService.MAX_HINTS).map((name) => `'${name}'`).join(", ");
  }

  private static isCatalogFundamentalPair(pair: KeyPair): boolean {
    return pair.column === "metric" && MetricCatalogService.isFundamentalName(pair.value);
  }

  private static isCatalogItemPair(pair: KeyPair): boolean {
    return pair.column === "item" && FreItemCatalogService.isItem(pair.value);
  }

  private static isGrowthName(metric: string): boolean {
    return DerivedMetricService.GROWTH_FUNDAMENTAL_NAMES.some((name) => metric === `${DerivedMetricService.FUNDAMENTAL_PREFIX}${name}`);
  }

  static getClosestKeys(value: string, keys: readonly string[]): string[] {
    const candidates = [...new Set(keys)].filter((key) => key !== value);
    return candidates
      .map((key) => ({ key, distance: KeyHintService.getEditDistance(value, key) }))
      .toSorted((left, right) => left.distance - right.distance || left.key.localeCompare(right.key))
      .slice(0, KeyHintService.MAX_SUGGESTIONS)
      .map((candidate) => candidate.key);
  }

  static getEditDistance(source: string, target: string): number {
    const sourceChars = source.split("");
    const targetChars = target.split("");
    let previous: number[] = Array.from({ length: targetChars.length + 1 }, (_entry, index) => index);
    for (const [sourceIndex, sourceChar] of sourceChars.entries()) {
      const current: number[] = [sourceIndex + 1];
      targetChars.forEach((targetChar, targetIndex) => {
        const substitutionCost = sourceChar === targetChar ? 0 : 1;
        const deletion = (previous[targetIndex + 1] ?? 0) + 1;
        const insertion = (current[targetIndex] ?? 0) + 1;
        const substitution = (previous[targetIndex] ?? 0) + substitutionCost;
        const cheapest = Math.min(deletion, insertion, substitution);
        current.push(cheapest);
      });
      previous = current;
    }
    return previous[targetChars.length] ?? 0;
  }

  private static readPairs(filters: readonly Constraint[]): KeyPair[] {
    const pairs = filters.flatMap(({ column, values }) => {
      return KeyHintService.isKeyColumn(column) ? values.map((value): KeyPair => ({ column, value })) : [];
    });
    const keyToPair = new Map(pairs.map((pair) => [`${pair.column} ${pair.value}`, pair]));
    return [...keyToPair.values()];
  }

  private static isDerivedName(metric: string): boolean {
    return DerivedMetricService.NAMES.some((name) => metric === `${DerivedMetricService.PREFIX}${name}`);
  }

  private static readReplacement(pair: KeyPair): string | undefined {
    if (pair.column !== "metric" || !KeyHintService.isRemovedMetric(pair.value)) {
      return undefined;
    }
    return DerivedMetricService.REMOVED_TO_FUNDAMENTAL[pair.value];
  }

  private static isRemovedMetric(metric: string): metric is RemovedDerivedMetric {
    return Object.hasOwn(DerivedMetricService.REMOVED_TO_FUNDAMENTAL, metric);
  }

  private static isKeyColumn(name: string): name is KeyColumn {
    return Object.hasOwn(KeyHintService.COLUMN_TO_FORM, name);
  }

  private async readStoredSql(pair: KeyPair): Promise<string> {
    if (pair.column === "asset_id") {
      return `SELECT DISTINCT asset_id AS key FROM (${await this.readAssetIdSource()})`;
    }
    return KeyHintService.COLUMN_TO_STORED_SQL[pair.column];
  }

  private async readAssetIdSource(): Promise<string> {
    const tables = await this.reader.readRows(KeyHintService.ASSET_ID_TABLES_SQL);
    return tables.map((row) => `SELECT asset_id FROM "${String(row.name)}"`).join(" UNION ALL ");
  }

  private async isKnown(pair: KeyPair): Promise<boolean> {
    // Why: a derived name the server no longer computes is unknown even when an older cache still holds its rows; the hint then names the fundamental metric.
    if (KeyHintService.readReplacement(pair) !== undefined) {
      return false;
    }
    const staticKeys = KeyHintService.COLUMN_TO_STATIC_KEYS[pair.column] ?? [];
    if (staticKeys.some((key) => key === pair.value)) {
      return true;
    }
    // Why: a fundamental of the StatusInvest catalog is a name the server writes for some assets and periods, so an empty answer for it is explained by explainEmpty, not called unknown.
    if (KeyHintService.isCatalogFundamentalPair(pair)) {
      return true;
    }
    // Why: an item of the FRE catalog is a valid number whatever the store holds; a filing may have no PDF text for it, so an empty answer is explained by explainEmpty, not called unknown.
    if (KeyHintService.isCatalogItemPair(pair)) {
      return true;
    }
    if (pair.column === "asset_id") {
      const rows = await this.reader.readRows(`SELECT 1 AS found FROM (${await this.readAssetIdSource()}) WHERE asset_id = ? LIMIT 1`, [pair.value]);
      return rows.length > 0;
    }
    const rows = await this.reader.readRows(KeyHintService.COLUMN_TO_LOOKUP_SQL[pair.column], [pair.value]);
    return rows.length > 0;
  }

  private async describe(pair: KeyPair): Promise<string> {
    const replacement = KeyHintService.readReplacement(pair);
    if (replacement !== undefined) {
      return `metric '${pair.value}' is no longer computed. Use ${replacement} instead: StatusInvest's yearly value, as_published, `
        + "in percent for margins and returns (read the unit). For the list, call get_guide with topic \"metrics\".";
    }
    const storedRows = await this.reader.readRows(await this.readStoredSql(pair));
    const storedKeys = storedRows.map((row) => String(row.key));
    const staticKeys = KeyHintService.COLUMN_TO_STATIC_KEYS[pair.column] ?? [];
    const knownKeys = [...staticKeys, ...storedKeys];
    const closest = KeyHintService.getClosestKeys(pair.value, knownKeys);
    const shown = pair.value.slice(0, KeyHintService.MAX_VALUE_CHARS);
    const suggestion = closest.length === 0 ? "" : ` The closest names are ${closest.join(", ")}.`;
    const part = KeyHintService.COLUMN_TO_DOC_TOPIC[pair.column];
    return `${pair.column} '${shown}' is not a known ${pair.column}.${suggestion} ${KeyHintService.COLUMN_TO_FORM[pair.column]} `
      + `For the list, call get_guide with topic "${part}".`;
  }
}
