import type { DatabasePort } from "@/Protocols/DatabaseProtocol.ts";
import type {
  DerivedName,
  FallbackFundamentalName,
  GrowthFundamentalName,
  FallbackRow,
  DerivedRow,
  DerivedUnit,
  GrowthRule,
  NamedFallbackValue,
  NamedValue,
  RemovedDerivedMetric,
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
const FIVE_YEARS = 5;
const PERCENT = 100;
const FUNDAMENTAL_PREFIX = "fundamental.";
export const DERIVED_FROM_CVM_UNIT = "derived_from_cvm";
// Why: one sentence for the answer note and for the sources guide, so the two cannot drift apart (ADR 0055, item 11).
export const PROVISIONAL_FALLBACK_NOTE = "These rows are provisional: when StatusInvest answers for the asset, its published values replace them.";

export class DerivedMetricService {
  static readonly PREFIX = "derived.";

  // Why: the consolidated statements (con) are the basis; the key is statement.<statement>.<code> as the CVM adapter writes it, with the dots of the account code as underscores.
  static readonly LINE_TO_METRIC: Readonly<Record<StatementLineName, string>> = {
    revenue: "statement.dre_con.3_01",
    gross_profit: "statement.dre_con.3_03",
    ebit: "statement.dre_con.3_05",
    net_income: "statement.dre_con.3_11",
    net_income_controllers: "statement.dre_con.3_11_01",
    current_assets: "statement.bpa_con.1_01",
    current_liabilities: "statement.bpp_con.2_01",
    equity: "statement.bpp_con.2_03",
    equity_non_controlling: "statement.bpp_con.2_03_09",
    cash: "statement.bpa_con.1_01_01",
    short_investments: "statement.bpa_con.1_01_02",
    short_term_loans: "statement.bpp_con.2_01_04",
    long_term_loans: "statement.bpp_con.2_02_01",
  };

  // Why: the derived names are only what StatusInvest does not publish; margins, ROE, ROA, net debt over EBIT and the five-year growth are fundamental.* (ADR 0051, amended by ADR 0054).
  static readonly NAME_TO_UNIT: ReadonlyMap<DerivedName, DerivedUnit> = new Map<DerivedName, DerivedUnit>([
    ["divida_bruta", "brl"],
    ["caixa", "brl"],
    ["divida_liquida", "brl"],
    ["receita_cagr3", "ratio"],
    ["lucro_cagr3", "ratio"],
  ]);

  // Why: a derived name that the server stopped writing, with the fundamental.* metric that StatusInvest publishes for the same measure; a query that still asks for one is told the equivalent, not left with zero rows. Margin over EBIT is the EBIT margin of StatusInvest.
  static readonly REMOVED_TO_FUNDAMENTAL: Readonly<Record<RemovedDerivedMetric, string>> = {
    "derived.margem_bruta": "fundamental.margembruta",
    "derived.margem_operacional": "fundamental.margemebit",
    "derived.margem_liquida": "fundamental.margemliquida",
    "derived.roe": "fundamental.roe",
    "derived.roa": "fundamental.roa",
    "derived.divida_liquida_ebit": "fundamental.dividaliquida_ebit",
    "derived.receita_cagr5": "fundamental.receitas_cagr5",
    "derived.lucro_cagr5": "fundamental.lucros_cagr5",
  };

  // Why: the names a query can read under derived.<name>; the key hint and the guide list them from here.
  static readonly NAMES: readonly DerivedName[] = [...DerivedMetricService.NAME_TO_UNIT.keys()];

  // Why: the five-year growths of the fundamentals need six years of statements; a query for them with no row says so, and their names are known (ADR 0055).
  static readonly GROWTH_FUNDAMENTAL_NAMES: readonly GrowthFundamentalName[] = ["receitas_cagr5", "lucros_cagr5"];

  // Why: the fundamental names computeFundamentals writes; a query for any other fundamental name is not answered from the CVM fallback, and the answer says so. A test checks this list against the rows computed.
  static readonly FALLBACK_FUNDAMENTAL_NAMES: readonly FallbackFundamentalName[] = [
    "margemliquida", "margembruta", "margemebit", "roe", "liquidezcorrente",
    "dividaliquida_ebit", "dividaliquida_patrimonioliquido", "receitas_cagr5", "lucros_cagr5",
  ];

  static isFallbackFundamentalName(name: string): boolean {
    return DerivedMetricService.FALLBACK_FUNDAMENTAL_NAMES.some((known) => known === name);
  }

  static readonly FUNDAMENTAL_PREFIX = "fundamental.";

  static readonly GROWTH_RULES: readonly GrowthRule[] = [
    { name: "receita_cagr3", line: "revenue", years: 3 },
    { name: "lucro_cagr3", line: "net_income", years: 3 },
  ];

  static isFinancialInstitution(lines: readonly StatementLine[]): boolean {
    // Why: a financial institution (a bank, an insurer) files its balance sheet without the cash line of an industrial company (1.01.01); with no such line the company is not read at all, so neither the derived names nor the CVM fallback give it a row (ADR 0055). A doubt, such as a company with no statement line, is no row.
    return !lines.some((line) => line.metric === DerivedMetricService.LINE_TO_METRIC.cash);
  }

  static compute(lines: readonly StatementLine[]): DerivedRow[] {
    if (DerivedMetricService.isFinancialInstitution(lines)) {
      return [];
    }
    // Why: the rows are computed from the statement lines the store holds for one asset; a flow is a quarter or a year, a stock is one balance sheet day. Only the debt and cash of a balance sheet day and the growth of the years are written here.
    const periods = [...DerivedMetricService.groupPeriods(lines).values()];
    const flows = periods
      .filter((period) => period.start !== period.end)
      .toSorted((left, right) => left.end.localeCompare(right.end));
    const stocks = periods.filter((period) => period.start === period.end);
    return [
      ...stocks.flatMap((stock) => DerivedMetricService.describeStock(stock)),
      ...DerivedMetricService.describeGrowth(flows),
    ];
  }

  static async readLines(reader: DatabasePort, assetId: string): Promise<StatementLine[]> {
    const rows = await reader.readRows(
      "SELECT CAST(reference_time_start AS VARCHAR) AS start, CAST(reference_time_end AS VARCHAR) AS end, metric, value, version FROM asset_metrics WHERE asset_id = ? AND metric LIKE 'statement.%'",
      [assetId],
    );
    return rows.flatMap((row) => DerivedMetricService.readStatementLine(row));
  }

  static computeFundamentals(lines: readonly StatementLine[]): FallbackRow[] {
    if (DerivedMetricService.isFinancialInstitution(lines)) {
      return [];
    }
    // Why: the fundamental indicators StatusInvest publishes, computed from the same statement lines, with StatusInvest's formula and scale (ADR 0055). A margin, a return and a growth are percent; a debt over EBIT or over equity is a multiple.
    const periods = [...DerivedMetricService.groupPeriods(lines).values()];
    const annuals = periods
      .filter((period) => period.start !== period.end && DerivedMetricService.isAnnual(period))
      .toSorted((left, right) => left.end.localeCompare(right.end));
    const stocks = periods.filter((period) => period.start === period.end);
    const endToStock = new Map(stocks.map((stock) => [stock.end, stock]));
    const yearRows = annuals.flatMap((annual) => {
      const values = annual.lineToValue;
      const stock = endToStock.get(annual.end);
      const netDebt = DerivedMetricService.readNetDebt(stock?.lineToValue);
      const controllersEquity = DerivedMetricService.readControllersEquity(stock?.lineToValue);
      const named: NamedFallbackValue[] = [
        ["margemliquida", DerivedMetricService.readPercent(values.net_income_controllers, values.revenue)],
        ["margembruta", DerivedMetricService.readPercent(values.gross_profit, values.revenue)],
        ["margemebit", DerivedMetricService.readPercent(values.ebit, values.revenue)],
        ["roe", DerivedMetricService.readPercent(values.net_income_controllers, controllersEquity)],
        ["liquidezcorrente", DerivedMetricService.readRatio(stock?.lineToValue.current_assets, stock?.lineToValue.current_liabilities)],
        ["dividaliquida_ebit", DerivedMetricService.readRatio(netDebt, values.ebit)],
        ["dividaliquida_patrimonioliquido", DerivedMetricService.readRatio(netDebt, controllersEquity)],
      ];
      return named.flatMap(([name, value]) => {
        return value === undefined ? [] : [DerivedMetricService.buildFallbackRow(name, annual, value)];
      });
    });
    const growthRows = [
      ["receitas_cagr5", "revenue"],
      ["lucros_cagr5", "net_income_controllers"],
    ] as const;
    const grown = growthRows.flatMap(([name, line]) => annuals.flatMap((current) => {
      const baseEnd = DerivedMetricService.shiftYears(current.end, -FIVE_YEARS);
      const base = annuals.find((candidate) => candidate.end === baseEnd);
      const currentValue = current.lineToValue[line];
      const value = base === undefined || currentValue === undefined
        ? undefined
        : DerivedMetricService.readCagr(base.lineToValue[line], currentValue, FIVE_YEARS);
      const period = { start: base?.start ?? current.start, end: current.end, version: current.version };
      return value === undefined ? [] : [DerivedMetricService.buildFallbackRow(name, period, value * PERCENT)];
    }));
    return [...yearRows, ...grown];
  }

  static async write(writer: DatabasePort, assetId: string): Promise<number> {
    // Why: the rows are written with the writer, inside the transaction of the statements load, so a failed load leaves the previous derived rows in place.
    const lines = await DerivedMetricService.readLines(writer, assetId);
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

  private static readControllersEquity(values: StatementPeriod["lineToValue"] | undefined): number | undefined {
    // Why: StatusInvest's equity is the controllers' share: the total equity (2.03) less the share of non-controlling holders (2.03.09); the line 2.03.01 is the share capital, not the equity. A missing 2.03.09 is no share of others, so it counts as zero.
    if (values?.equity === undefined) {
      return undefined;
    }
    return values.equity - (values.equity_non_controlling ?? NO_AMOUNT);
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

  private static readPercent(numerator: number | undefined, denominator: number | undefined): number | undefined {
    return DerivedMetricService.buildPercent(DerivedMetricService.readRatio(numerator, denominator));
  }

  private static buildPercent(value: number | undefined): number | undefined {
    return value === undefined ? undefined : value * PERCENT;
  }

  private static buildFallbackRow(
    name: FallbackFundamentalName,
    period: Pick<StatementPeriod, "start" | "end" | "version">,
    value: number,
  ): FallbackRow {
    return {
      value,
      metric: `${FUNDAMENTAL_PREFIX}${name}`,
      start: period.start,
      end: period.end,
      unit: DERIVED_FROM_CVM_UNIT,
      version: period.version,
    };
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
