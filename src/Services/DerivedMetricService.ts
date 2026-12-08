import type { DatabasePort } from "@/Protocols/DatabaseProtocol.ts";
import type {
  DerivedName,
  DerivedRow,
  DerivedUnit,
  GrowthRule,
  NamedValue,
  StatementLine,
  StatementLineName,
  StatementPeriod,
} from "@/Protocols/DerivedMetricProtocol.ts";

const MS_PER_DAY = 86_400_000;
const ANNUAL_MIN_DAYS = 350;
const YEAR_LENGTH = 4;
const INSERT_BATCH_ROWS = 200;
const NO_AMOUNT = 0;
const COLUMNS_PER_ROW = 7;

export class DerivedMetricService {
  static readonly PREFIX = "derived.";

  // Why: the consolidated statements (con) are the basis; the key is statement.<statement>.<code> as the CVM adapter writes it, with the dots of the account code as underscores.
  static readonly LINE_TO_METRIC: Readonly<Record<StatementLineName, string>> = {
    revenue: "statement.dre_con.3_01",
    gross_profit: "statement.dre_con.3_03",
    ebit: "statement.dre_con.3_05",
    net_income: "statement.dre_con.3_11",
    total_assets: "statement.bpa_con.1",
    equity: "statement.bpp_con.2_03",
    cash: "statement.bpa_con.1_01_01",
    short_investments: "statement.bpa_con.1_01_02",
    short_term_loans: "statement.bpp_con.2_01_04",
    long_term_loans: "statement.bpp_con.2_02_01",
  };

  static readonly NAME_TO_UNIT: ReadonlyMap<DerivedName, DerivedUnit> = new Map<DerivedName, DerivedUnit>([
    ["margem_bruta", "ratio"],
    ["margem_operacional", "ratio"],
    ["margem_liquida", "ratio"],
    ["roe", "ratio"],
    ["roa", "ratio"],
    ["divida_bruta", "brl"],
    ["caixa", "brl"],
    ["divida_liquida", "brl"],
    ["divida_liquida_ebit", "ratio"],
    ["receita_cagr3", "ratio"],
    ["receita_cagr5", "ratio"],
    ["lucro_cagr3", "ratio"],
    ["lucro_cagr5", "ratio"],
  ]);

  // Why: the names a query can read under derived.<name>; the key hint and the guide list them from here.
  static readonly NAMES: readonly DerivedName[] = [...DerivedMetricService.NAME_TO_UNIT.keys()];

  static readonly GROWTH_RULES: readonly GrowthRule[] = [
    { name: "receita_cagr3", line: "revenue", years: 3 },
    { name: "receita_cagr5", line: "revenue", years: 5 },
    { name: "lucro_cagr3", line: "net_income", years: 3 },
    { name: "lucro_cagr5", line: "net_income", years: 5 },
  ];

  static compute(lines: readonly StatementLine[]): DerivedRow[] {
    // Why: the rows are computed from the statement lines the store holds for one asset; a flow is a quarter or a year, a stock is one balance sheet day.
    const periods = [...DerivedMetricService.groupPeriods(lines).values()];
    const flows = periods
      .filter((period) => period.start !== period.end)
      .toSorted((left, right) => left.end.localeCompare(right.end));
    const stocks = periods.filter((period) => period.start === period.end);
    const endToStock = new Map(stocks.map((stock) => [stock.end, stock]));
    return [
      ...flows.flatMap((flow) => DerivedMetricService.describeFlow(flow, endToStock.get(flow.end))),
      ...stocks.flatMap((stock) => DerivedMetricService.describeStock(stock)),
      ...DerivedMetricService.describeGrowth(flows),
    ];
  }

  static async write(writer: DatabasePort, assetId: string): Promise<number> {
    // Why: the rows are written with the writer, inside the transaction of the statements load, so a failed load leaves the previous derived rows in place.
    const rows = await writer.readRows(
      "SELECT CAST(reference_time_start AS VARCHAR) AS start, CAST(reference_time_end AS VARCHAR) AS end, metric, value, version FROM asset_metrics WHERE asset_id = ? AND metric LIKE 'statement.%'",
      [assetId],
    );
    const lines = rows.flatMap((row) => DerivedMetricService.readStatementLine(row));
    const derived = DerivedMetricService.compute(lines);
    await writer.run("DELETE FROM asset_metrics WHERE asset_id = ? AND metric LIKE 'derived.%'", [assetId]);
    const placeholder = `(${Array.from({ length: COLUMNS_PER_ROW }, () => "?").join(", ")})`;
    for (let start = 0; start < derived.length; start += INSERT_BATCH_ROWS) {
      const batch = derived.slice(start, start + INSERT_BATCH_ROWS);
      const placeholders = batch.map(() => placeholder).join(", ");
      const values = batch.flatMap((row) => [
        assetId, row.metric, row.start, row.end, row.value, row.unit, row.version,
      ]);
      await writer.run(
        `INSERT INTO asset_metrics (asset_id, metric, reference_time_start, reference_time_end, value, unit, version) VALUES ${placeholders}`,
        values,
      );
    }
    return derived.length;
  }

  private static readStatementLine(row: Record<string, unknown>): StatementLine[] {
    const metric = String(row.metric);
    // Why: a statement row of a line this service does not read is kept in the store and ignored here.
    if (DerivedMetricService.readLineName(metric) === undefined) {
      return [];
    }
    const version = row.version === null || row.version === undefined ? null : Number(row.version);
    return [{ start: String(row.start), end: String(row.end), value: Number(row.value), version, metric }];
  }

  private static groupPeriods(lines: readonly StatementLine[]): Map<string, StatementPeriod> {
    const keyToPeriod = new Map<string, StatementPeriod>();
    for (const line of lines) {
      const name = DerivedMetricService.readLineName(line.metric);
      if (name === undefined) {
        continue;
      }
      const key = `${line.start}|${line.end}`;
      const period = keyToPeriod.get(key) ?? { start: line.start, end: line.end, lineToValue: {}, version: null };
      period.lineToValue[name] = line.value;
      period.version = DerivedMetricService.readLatestVersion(period.version, line.version);
      keyToPeriod.set(key, period);
    }
    return keyToPeriod;
  }

  private static readLineName(metric: string): StatementLineName | undefined {
    const names = Object.keys(DerivedMetricService.LINE_TO_METRIC) as StatementLineName[];
    return names.find((name) => DerivedMetricService.LINE_TO_METRIC[name] === metric);
  }

  private static readLatestVersion(left: number | null, right: number | null): number | null {
    if (left === null) {
      return right;
    }
    return right === null ? left : Math.max(left, right);
  }

  private static describeFlow(flow: StatementPeriod, stock: StatementPeriod | undefined): DerivedRow[] {
    const values = flow.lineToValue;
    const margins: NamedValue[] = [
      ["margem_bruta", DerivedMetricService.readRatio(values.gross_profit, values.revenue)],
      ["margem_operacional", DerivedMetricService.readRatio(values.ebit, values.revenue)],
      ["margem_liquida", DerivedMetricService.readRatio(values.net_income, values.revenue)],
    ];
    // Why: ROE, ROA and net debt over EBIT are written for a year only, over the balance sheet of the same year end; they are not averages.
    const yearOnly: NamedValue[] = DerivedMetricService.isAnnual(flow)
      ? [
          ["roe", DerivedMetricService.readRatio(values.net_income, stock?.lineToValue.equity)],
          ["roa", DerivedMetricService.readRatio(values.net_income, stock?.lineToValue.total_assets)],
          ["divida_liquida_ebit", DerivedMetricService.readRatio(DerivedMetricService.readNetDebt(stock?.lineToValue), values.ebit)],
        ]
      : [];
    return DerivedMetricService.buildRows([...margins, ...yearOnly], flow);
  }

  private static describeStock(stock: StatementPeriod): DerivedRow[] {
    const values = stock.lineToValue;
    return DerivedMetricService.buildRows([
      ["divida_bruta", DerivedMetricService.readGrossDebt(values)],
      ["caixa", DerivedMetricService.readCash(values)],
      ["divida_liquida", DerivedMetricService.readNetDebt(values)],
    ], stock);
  }

  private static describeGrowth(flows: readonly StatementPeriod[]): DerivedRow[] {
    const annuals = flows.filter((flow) => DerivedMetricService.isAnnual(flow));
    return DerivedMetricService.GROWTH_RULES.flatMap((rule) => annuals.flatMap((current) => {
      const baseEnd = DerivedMetricService.shiftYears(current.end, -rule.years);
      const base = annuals.find((candidate) => candidate.end === baseEnd);
      if (base === undefined) {
        return [];
      }
      const baseValue = base.lineToValue[rule.line];
      const value = DerivedMetricService.readCagr(baseValue, current.lineToValue[rule.line], rule.years);
      const period = { start: base.start, end: current.end, version: current.version };
      return value === undefined ? [] : [DerivedMetricService.buildRow(rule.name, period, value)];
    }));
  }

  private static readCagr(base: number | undefined, current: number | undefined, years: number): number | undefined {
    // Why: a compound growth rate needs both ends above zero; a company that lost money in either year has no rate, so no row is written.
    if (base === undefined || current === undefined || base <= 0 || current <= 0) {
      return undefined;
    }
    return (current / base) ** (1 / years) - 1;
  }

  private static readGrossDebt(values: StatementPeriod["lineToValue"]): number | undefined {
    // Why: a company files its loans in two lines (current and long term); one of them alone is the debt, and neither means there is no debt line to read.
    if (values.short_term_loans === undefined && values.long_term_loans === undefined) {
      return undefined;
    }
    return (values.short_term_loans ?? NO_AMOUNT) + (values.long_term_loans ?? NO_AMOUNT);
  }

  private static readCash(values: StatementPeriod["lineToValue"]): number | undefined {
    if (values.cash === undefined) {
      return undefined;
    }
    return values.cash + (values.short_investments ?? NO_AMOUNT);
  }

  private static readNetDebt(values: StatementPeriod["lineToValue"] | undefined): number | undefined {
    if (values === undefined) {
      return undefined;
    }
    const grossDebt = DerivedMetricService.readGrossDebt(values);
    const cash = DerivedMetricService.readCash(values);
    return grossDebt === undefined || cash === undefined ? undefined : grossDebt - cash;
  }

  private static readRatio(numerator: number | undefined, denominator: number | undefined): number | undefined {
    // Why: a ratio is written only over a positive denominator; a negative equity or a zero revenue gives no ratio that means anything.
    if (numerator === undefined || denominator === undefined || denominator <= 0) {
      return undefined;
    }
    return numerator / denominator;
  }

  private static isAnnual(period: StatementPeriod): boolean {
    const days = (Date.parse(period.end) - Date.parse(period.start)) / MS_PER_DAY;
    return days >= ANNUAL_MIN_DAYS;
  }

  private static shiftYears(end: string, years: number): string {
    return `${Number(end.slice(0, YEAR_LENGTH)) + years}${end.slice(YEAR_LENGTH)}`;
  }

  private static buildRows(named: readonly NamedValue[], period: Pick<StatementPeriod, "start" | "end" | "version">): DerivedRow[] {
    return named.flatMap(([name, value]) => {
      if (value === undefined) {
        return [];
      }
      return [DerivedMetricService.buildRow(name, period, value)];
    });
  }

  private static buildRow(name: DerivedName, period: Pick<StatementPeriod, "start" | "end" | "version">, value: number): DerivedRow {
    const unit = DerivedMetricService.NAME_TO_UNIT.get(name) ?? "ratio";
    return {
      value,
      unit,
      metric: `${DerivedMetricService.PREFIX}${name}`,
      start: period.start,
      end: period.end,
      version: period.version,
    };
  }
}
