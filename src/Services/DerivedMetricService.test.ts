import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DuckDbAdapter } from "@/Adapters/DuckDb/DuckDbAdapter.ts";
import type { DerivedName, StatementLine, StatementLineName } from "@/Protocols/DerivedMetricProtocol.ts";
import { DERIVED_FROM_CVM_UNIT, DerivedMetricService } from "@/Services/DerivedMetricService.ts";

const ASSET_ID = "BR:stock:WEGE3";
const OTHER_ASSET_ID = "BR:stock:PETR4";
const YEAR_START = "2024-01-01";
const YEAR_END = "2024-12-31";
const BASE_YEAR_START = "2021-01-01";
const BASE_YEAR_END = "2021-12-31";
const OLD_YEAR_START = "2019-01-01";
const OLD_YEAR_END = "2019-12-31";
const QUARTER_START = "2024-07-01";
const QUARTER_END = "2024-09-30";
const RATIO_UNIT = "ratio";
const BRL_UNIT = "brl";
const TEMP_PREFIX = join(tmpdir(), "derived-metric-test-");
const CAGR_PRECISION = 10;
const FUNDAMENTAL_PREFIX = "fundamental.";
const REMOVED_METRIC = "derived.margem_liquida";
const REVENUE = 1000;
const NET_INCOME = 100;
const CASH = 50;
const SHORT_INVESTMENTS = 25;
const SHORT_TERM_LOANS = 100;
const LONG_TERM_LOANS = 300;
const STATUSINVEST_INDICATORS = join(import.meta.dirname, "..", "Testing", "fixtures", "statusinvest", "indicatorhistorical-csan3.json");

const METRIC_OF = DerivedMetricService.LINE_TO_METRIC;

type MetricRow = {
  metric: string;
  value: number;
};

const buildMetricName = (name: DerivedName): string => `${DerivedMetricService.PREFIX}${name}`;

const buildLine = (
  name: StatementLineName,
  start: string,
  end: string,
  value: number,
  version: number | null = 1,
): StatementLine => ({ metric: METRIC_OF[name], start, end, value, version });

const buildYearLines = (start: string, end: string, revenue: number): StatementLine[] => [
  buildLine("revenue", start, end, revenue),
  buildLine("net_income", start, end, NET_INCOME),
  buildLine("cash", end, end, CASH),
  buildLine("short_investments", end, end, SHORT_INVESTMENTS),
  buildLine("short_term_loans", end, end, SHORT_TERM_LOANS),
  buildLine("long_term_loans", end, end, LONG_TERM_LOANS),
];

const readValue = (rows: readonly MetricRow[], name: DerivedName): number | undefined => {
  return rows.find((row) => row.metric === buildMetricName(name))?.value;
};

const readLinesWithout = (lines: readonly StatementLine[], names: readonly StatementLineName[]): StatementLine[] => {
  const metrics = names.map((name) => METRIC_OF[name]);
  return lines.filter((item) => !metrics.includes(item.metric));
};

describe("DerivedMetricService.compute()", () => {
  it("derives the debt, the cash and the net debt of a balance sheet day, in reais", () => {
    const yearLines = buildYearLines(YEAR_START, YEAR_END, REVENUE);
    const rows = DerivedMetricService.compute(yearLines);

    expect(readValue(rows, "divida_bruta")).toBe(400);
    expect(readValue(rows, "caixa")).toBe(75);
    expect(readValue(rows, "divida_liquida")).toBe(325);
  });

  it("gives each row its period, unit and version, and a balance sheet row the year end as both ends", () => {
    const yearLines = buildYearLines(YEAR_START, YEAR_END, REVENUE);
    const rows = DerivedMetricService.compute(yearLines);

    expect(rows.find((row) => row.metric === buildMetricName("divida_liquida"))).toStrictEqual({
      metric: buildMetricName("divida_liquida"),
      start: YEAR_END,
      end: YEAR_END,
      value: 325,
      unit: BRL_UNIT,
      version: 1,
    });
  });

  it("reads the cash alone when the short-term investments are not filed, and the loans alone when one is missing", () => {
    const yearLines = buildYearLines(YEAR_START, YEAR_END, REVENUE);
    const lines = readLinesWithout(yearLines, ["short_investments", "long_term_loans"]);
    const rows = DerivedMetricService.compute(lines);

    expect(readValue(rows, "caixa")).toBe(CASH);
    expect(readValue(rows, "divida_bruta")).toBe(SHORT_TERM_LOANS);
    expect(readValue(rows, "divida_liquida")).toBe(SHORT_TERM_LOANS - CASH);
  });

  it("writes no debt row when the company files neither loan line", () => {
    const yearLines = buildYearLines(YEAR_START, YEAR_END, REVENUE);
    const lines = readLinesWithout(yearLines, ["short_term_loans", "long_term_loans"]);
    const rows = DerivedMetricService.compute(lines);

    expect(readValue(rows, "divida_bruta")).toBeUndefined();
    expect(readValue(rows, "divida_liquida")).toBeUndefined();
    expect(readValue(rows, "caixa")).toBe(CASH + SHORT_INVESTMENTS);
  });

  it("writes no growth row for a quarter, which needs years", () => {
    const lines = [
      buildLine("revenue", QUARTER_START, QUARTER_END, 300),
      buildLine("net_income", QUARTER_START, QUARTER_END, 30),
    ];
    const rows = DerivedMetricService.compute(lines);

    expect(readValue(rows, "receita_cagr3")).toBeUndefined();
    expect(readValue(rows, "lucro_cagr3")).toBeUndefined();
  });

  it("derives the three-year growth of revenue and net income from the annual periods", () => {
    const lines = [
      ...buildYearLines(YEAR_START, YEAR_END, REVENUE),
      buildLine("revenue", BASE_YEAR_START, BASE_YEAR_END, 500),
      buildLine("net_income", BASE_YEAR_START, BASE_YEAR_END, 50),
    ];
    const rows = DerivedMetricService.compute(lines);
    const revenue3 = rows.find((row) => row.metric === buildMetricName("receita_cagr3"));
    const income3 = rows.find((row) => row.metric === buildMetricName("lucro_cagr3"));

    expect(revenue3).toMatchObject({ start: BASE_YEAR_START, end: YEAR_END, unit: RATIO_UNIT, version: 1 });
    expect(revenue3?.value).toBeCloseTo(2 ** (1 / 3) - 1, CAGR_PRECISION);
    expect(income3?.start).toBe(BASE_YEAR_START);
    expect(income3?.value).toBeCloseTo(2 ** (1 / 3) - 1, CAGR_PRECISION);
  });

  it("writes no growth row when a base year lost money or is missing", () => {
    const lines = [
      ...buildYearLines(YEAR_START, YEAR_END, REVENUE),
      buildLine("net_income", BASE_YEAR_START, BASE_YEAR_END, -20),
    ];
    const rows = DerivedMetricService.compute(lines);

    expect(readValue(rows, "lucro_cagr3")).toBeUndefined();
    expect(readValue(rows, "receita_cagr3")).toBeUndefined();
  });

  it("writes only the names StatusInvest does not publish", () => {
    const lines = [
      ...buildYearLines(YEAR_START, YEAR_END, REVENUE),
      buildLine("revenue", BASE_YEAR_START, BASE_YEAR_END, 500),
      buildLine("net_income", BASE_YEAR_START, BASE_YEAR_END, 50),
      buildLine("revenue", OLD_YEAR_START, OLD_YEAR_END, 250),
    ];
    const metrics = new Set(DerivedMetricService.compute(lines).map((row) => row.metric));

    expect(metrics).toStrictEqual(new Set(DerivedMetricService.NAMES.map((name) => buildMetricName(name))));
    expect(DerivedMetricService.NAMES).toStrictEqual([
      "divida_bruta", "caixa", "divida_liquida", "receita_cagr3", "lucro_cagr3",
    ]);
  });

  it("maps every removed derived name to a fundamental metric that StatusInvest publishes", () => {
    const indicators = new Set(
      (JSON.parse(readFileSync(STATUSINVEST_INDICATORS, "utf8")) as { data: { key: string }[] }).data.map((item) => item.key),
    );
    for (const [removed, fundamental] of Object.entries(DerivedMetricService.REMOVED_TO_FUNDAMENTAL)) {
      const fundamentalKey = fundamental.slice(FUNDAMENTAL_PREFIX.length);
      expect(removed.startsWith(DerivedMetricService.PREFIX)).toBe(true);
      expect(DerivedMetricService.NAMES).not.toContain(removed.slice(DerivedMetricService.PREFIX.length));
      expect(fundamental.startsWith(FUNDAMENTAL_PREFIX)).toBe(true);
      expect(indicators.has(fundamentalKey)).toBe(true);
    }
  });

  it("writes no row for a company without statement lines", () => {
    expect(DerivedMetricService.compute([])).toStrictEqual([]);
  });
});

describe("DerivedMetricService.computeFundamentals()", () => {
  const FIVE_YEAR_BASE_START = "2019-01-01";
  const FIVE_YEAR_BASE_END = "2019-12-31";

  const readFundamental = (rows: readonly MetricRow[], name: string): number | undefined => {
    return rows.find((row) => row.metric === `fundamental.${name}`)?.value;
  };

  const buildAllNamesLines = (): StatementLine[] => [
    ...buildYearLines(YEAR_START, YEAR_END, REVENUE),
    buildLine("gross_profit", YEAR_START, YEAR_END, 400),
    buildLine("ebit", YEAR_START, YEAR_END, 200),
    buildLine("net_income_controllers", YEAR_START, YEAR_END, 100),
    buildLine("current_assets", YEAR_END, YEAR_END, 500),
    buildLine("current_liabilities", YEAR_END, YEAR_END, 250),
    buildLine("equity", YEAR_END, YEAR_END, 800),
    buildLine("equity_non_controlling", YEAR_END, YEAR_END, 200),
    buildLine("revenue", FIVE_YEAR_BASE_START, FIVE_YEAR_BASE_END, 250),
    buildLine("net_income_controllers", FIVE_YEAR_BASE_START, FIVE_YEAR_BASE_END, 25),
  ];

  it("names the fundamentals it computes in the fallback list, and no other name", () => {
    const names = [...new Set(DerivedMetricService.computeFundamentals(buildAllNamesLines())
      .map((row) => row.metric.slice(FUNDAMENTAL_PREFIX.length)))]
      .toSorted();

    // Why: the list the query answer reads to name a fundamental the fallback does not compute; the sorted names are written out here, so a name added to one side only fails.
    expect(names).toStrictEqual([
      "dividaliquida_ebit", "dividaliquida_patrimonioliquido", "liquidezcorrente", "lucros_cagr5", "margembruta",
      "margemebit", "margemliquida", "receitas_cagr5", "roe",
    ]);
    expect([...DerivedMetricService.FALLBACK_FUNDAMENTAL_NAMES].toSorted()).toStrictEqual(names);
  });

  it("answers the names of the fallback list, and no other, with isFallbackFundamentalName()", () => {
    expect(DerivedMetricService.isFallbackFundamentalName("roe")).toBe(true);
    expect(DerivedMetricService.isFallbackFundamentalName("lpa")).toBe(false);
    expect(DerivedMetricService.isFallbackFundamentalName("margemebitda")).toBe(false);
  });

  it("computes the StatusInvest margins, ROE, liquidity and debt ratios in its scale, and the five-year growth in percent", () => {
    const rows = DerivedMetricService.computeFundamentals(buildAllNamesLines());

    expect(readFundamental(rows, "margemliquida")).toBe(10);
    expect(readFundamental(rows, "margembruta")).toBe(40);
    expect(readFundamental(rows, "margemebit")).toBe(20);
    expect(readFundamental(rows, "roe")).toBeCloseTo((100 / 600) * 100, CAGR_PRECISION);
    expect(readFundamental(rows, "liquidezcorrente")).toBe(2);
    expect(readFundamental(rows, "receitas_cagr5")).toBeCloseTo((4 ** (1 / 5) - 1) * 100, CAGR_PRECISION);
    expect(readFundamental(rows, "lucros_cagr5")).toBeCloseTo((4 ** (1 / 5) - 1) * 100, CAGR_PRECISION);
    expect(rows.map((row) => row.unit)).toStrictEqual(rows.map(() => DERIVED_FROM_CVM_UNIT));
  });

  it("writes no multiple over EBIT for a negative EBIT, which StatusInvest would publish as a negative value", () => {
    const lines = [
      ...buildYearLines(YEAR_START, YEAR_END, REVENUE),
      buildLine("ebit", YEAR_START, YEAR_END, -50),
    ];
    const rows = DerivedMetricService.computeFundamentals(lines);

    expect(readFundamental(rows, "dividaliquida_ebit")).toBeUndefined();
  });

  it("writes no ROE for a negative controllers' equity, because the ratio means nothing", () => {
    const lines = [
      ...buildYearLines(YEAR_START, YEAR_END, REVENUE),
      buildLine("net_income_controllers", YEAR_START, YEAR_END, 100),
      buildLine("equity", YEAR_END, YEAR_END, -40),
    ];
    const rows = DerivedMetricService.computeFundamentals(lines);

    expect(readFundamental(rows, "roe")).toBeUndefined();
  });

  // Why: the WEGE3 figures are the filed values of CVM for 2024 and 2025 (R$), in the DFP; the published StatusInvest ROE is 27.21 and 36.61.
  describe("with the WEGE3 statements of 2024 and 2025", () => {
    const WEGE_2024_END = "2024-12-31";
    const WEGE_2025_START = "2025-01-01";
    const WEGE_2025_END = "2025-12-31";
    const WEGE_2024_EQUITY = 23_125_217_000;
    const WEGE_2024_NON_CONTROLLING = 920_996_000;
    const WEGE_2024_NET_INCOME_CONTROLLERS = 6_042_593_000;
    const WEGE_2025_EQUITY = 18_553_364_000;
    const WEGE_2025_NON_CONTROLLING = 1_136_179_000;
    const WEGE_2025_NET_INCOME_CONTROLLERS = 6_376_219_000;
    // Why: the net debt that gives the published ratio, -0.198 over the controllers' equity: a cash of 4.4 bi with no loans, the round value of the WEGE3 net debt in 2024.
    const WEGE_2024_CASH = 4_400_000_000;
    const WEGE_2024_CONSOLIDATED_RATIO = -0.1903;
    const WEGE_2024_PUBLISHED_RATIO = -0.198;
    const WEGE_PRECISION = 3;
    const ROE_DIGITS = 2;

    const readWege = (lines: StatementLine[], name: string, end: string): number | undefined => {
      return DerivedMetricService.computeFundamentals(lines)
        .find((row) => row.metric === `${FUNDAMENTAL_PREFIX}${name}` && row.end === end)?.value;
    };

    it("computes the ROE over the controllers' equity, as StatusInvest does (27.21 and 36.61)", () => {
      const lines = [
        buildLine("net_income_controllers", YEAR_START, WEGE_2024_END, WEGE_2024_NET_INCOME_CONTROLLERS),
        buildLine("equity", WEGE_2024_END, WEGE_2024_END, WEGE_2024_EQUITY),
        buildLine("equity_non_controlling", WEGE_2024_END, WEGE_2024_END, WEGE_2024_NON_CONTROLLING),
        buildLine("net_income_controllers", WEGE_2025_START, WEGE_2025_END, WEGE_2025_NET_INCOME_CONTROLLERS),
        buildLine("equity", WEGE_2025_END, WEGE_2025_END, WEGE_2025_EQUITY),
        buildLine("equity_non_controlling", WEGE_2025_END, WEGE_2025_END, WEGE_2025_NON_CONTROLLING),
        buildLine("cash", WEGE_2024_END, WEGE_2024_END, WEGE_2024_CASH),
      ];

      const roe2024 = readWege(lines, "roe", WEGE_2024_END);
      const roe2025 = readWege(lines, "roe", WEGE_2025_END);

      expect(roe2024).toBeCloseTo(27.21, ROE_DIGITS);
      expect(roe2025).toBeCloseTo(36.61, ROE_DIGITS);
    });

    it("computes the net debt over the controllers' equity, as StatusInvest does (-0.198), not over the total equity", () => {
      const lines = [
        buildLine("net_income_controllers", YEAR_START, WEGE_2024_END, WEGE_2024_NET_INCOME_CONTROLLERS),
        buildLine("equity", WEGE_2024_END, WEGE_2024_END, WEGE_2024_EQUITY),
        buildLine("equity_non_controlling", WEGE_2024_END, WEGE_2024_END, WEGE_2024_NON_CONTROLLING),
        buildLine("cash", WEGE_2024_END, WEGE_2024_END, WEGE_2024_CASH),
        buildLine("short_term_loans", WEGE_2024_END, WEGE_2024_END, 0),
      ];
      const ratio = readWege(lines, "dividaliquida_patrimonioliquido", WEGE_2024_END);

      expect(ratio).toBeCloseTo(WEGE_2024_PUBLISHED_RATIO, WEGE_PRECISION);
      expect(ratio).not.toBeCloseTo(WEGE_2024_CONSOLIDATED_RATIO, WEGE_PRECISION);
    });
  });
});

describe("DerivedMetricService.write()", () => {
  let directory: string;
  let writer: DuckDbAdapter;

  beforeEach(async () => {
    directory = mkdtempSync(TEMP_PREFIX);
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    writer = await DuckDbAdapter.openWriter(join(directory, "cache.duckdb"));
    await writer.run(
      "CREATE TABLE asset_metrics (asset_id VARCHAR NOT NULL, metric VARCHAR NOT NULL, reference_time_start DATE NOT NULL, reference_time_end DATE NOT NULL, value DOUBLE, unit VARCHAR NOT NULL, version INTEGER, filing_id VARCHAR, PRIMARY KEY (asset_id, metric, reference_time_start, reference_time_end))",
    );
  });

  afterEach(() => {
    writer.close();
    vi.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  const insertStatement = async (assetId: string, statementLine: StatementLine): Promise<void> => {
    await writer.run(
      "INSERT INTO asset_metrics (asset_id, metric, reference_time_start, reference_time_end, value, unit, version) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [
        assetId, statementLine.metric, statementLine.start, statementLine.end, statementLine.value, BRL_UNIT,
        statementLine.version,
      ],
    );
  };

  const readDerived = (assetId: string): Promise<Record<string, unknown>[]> => {
    return writer.readRows(
      "SELECT metric, CAST(reference_time_start AS VARCHAR) AS start, CAST(reference_time_end AS VARCHAR) AS end, value, unit FROM asset_metrics WHERE asset_id = ? AND metric LIKE 'derived.%' ORDER BY metric",
      [assetId],
    );
  };

  it("stores the derived rows of the asset from its statement rows", async () => {
    for (const statementLine of buildYearLines(YEAR_START, YEAR_END, REVENUE)) {
      await insertStatement(ASSET_ID, statementLine);
    }

    const written = await DerivedMetricService.write(writer, ASSET_ID);
    const stored = await readDerived(ASSET_ID);

    expect(written).toBe(stored.length);
    expect(stored).toContainEqual({
      metric: buildMetricName("divida_liquida"),
      start: YEAR_END,
      end: YEAR_END,
      value: 325,
      unit: BRL_UNIT,
    });
    expect(stored.map((row) => row.metric)).not.toContain(REMOVED_METRIC);
  });

  it("replaces the derived rows of the asset and leaves another asset alone", async () => {
    for (const statementLine of buildYearLines(YEAR_START, YEAR_END, REVENUE)) {
      await insertStatement(ASSET_ID, statementLine);
      await insertStatement(OTHER_ASSET_ID, statementLine);
    }
    await DerivedMetricService.write(writer, ASSET_ID);
    await DerivedMetricService.write(writer, OTHER_ASSET_ID);
    const otherBefore = await readDerived(OTHER_ASSET_ID);

    await writer.run("DELETE FROM asset_metrics WHERE asset_id = ? AND metric = ?", [ASSET_ID, METRIC_OF.cash]);
    await DerivedMetricService.write(writer, ASSET_ID);

    expect(otherBefore.length).toBeGreaterThan(0);
    const assetRows = await readDerived(ASSET_ID);
    expect(assetRows.map((row) => row.metric)).not.toContain(buildMetricName("caixa"));
    expect(await readDerived(OTHER_ASSET_ID)).toStrictEqual(otherBefore);
  });

  it("drops the rows of a name it no longer computes, left in an older cache", async () => {
    const staleLine: StatementLine = { ...buildLine("cash", YEAR_END, YEAR_END, CASH), metric: REMOVED_METRIC };
    await insertStatement(ASSET_ID, staleLine);
    for (const statementLine of buildYearLines(YEAR_START, YEAR_END, REVENUE)) {
      await insertStatement(ASSET_ID, statementLine);
    }

    await DerivedMetricService.write(writer, ASSET_ID);

    expect((await readDerived(ASSET_ID)).map((row) => row.metric)).not.toContain(REMOVED_METRIC);
  });

  it("writes no row for an asset without statement lines", async () => {
    const written = await DerivedMetricService.write(writer, ASSET_ID);

    expect(written).toBe(0);
    expect(await readDerived(ASSET_ID)).toStrictEqual([]);
  });
});

describe("DerivedMetricService.isFinancialInstitution()", () => {
  const buildBankLines = (): StatementLine[] => [
    buildLine("revenue", YEAR_START, YEAR_END, REVENUE),
    buildLine("gross_profit", YEAR_START, YEAR_END, 400),
    buildLine("ebit", YEAR_START, YEAR_END, 200),
    buildLine("net_income", YEAR_START, YEAR_END, NET_INCOME),
    buildLine("net_income_controllers", YEAR_START, YEAR_END, 100),
    buildLine("current_assets", YEAR_END, YEAR_END, 500),
    buildLine("current_liabilities", YEAR_END, YEAR_END, 250),
    buildLine("equity", YEAR_END, YEAR_END, 800),
    buildLine("long_term_loans", YEAR_END, YEAR_END, LONG_TERM_LOANS),
  ];

  const buildIndustrialLines = (): StatementLine[] => [
    ...buildYearLines(YEAR_START, YEAR_END, REVENUE),
    buildLine("gross_profit", YEAR_START, YEAR_END, 400),
    buildLine("ebit", YEAR_START, YEAR_END, 200),
    buildLine("net_income_controllers", YEAR_START, YEAR_END, 100),
    buildLine("current_assets", YEAR_END, YEAR_END, 500),
    buildLine("current_liabilities", YEAR_END, YEAR_END, 250),
    buildLine("equity", YEAR_END, YEAR_END, 800),
    buildLine("equity_non_controlling", YEAR_END, YEAR_END, 200),
  ];

  it("gives no derived name and no fundamental to a bank, even with 1.01 and 2.01 present", () => {
    // Why: a bank's statements of the CVM plan have revenue from the financial intermediation and the 1.01 and 2.01 totals, but no cash line 1.01.01 (the fixture is that shape).
    const bankLines = buildBankLines();

    expect(DerivedMetricService.isFinancialInstitution(bankLines)).toBe(true);
    expect(DerivedMetricService.compute(bankLines)).toStrictEqual([]);
    expect(DerivedMetricService.computeFundamentals(bankLines)).toStrictEqual([]);
  });

  it("reads an industrial company, whose statements have the cash line", () => {
    const industrialLines = buildIndustrialLines();
    const rows = DerivedMetricService.computeFundamentals(industrialLines);
    const liquidity = rows.find((row) => row.metric === "fundamental.liquidezcorrente");
    const derivedRows = DerivedMetricService.compute(industrialLines);

    expect(DerivedMetricService.isFinancialInstitution(industrialLines)).toBe(false);
    expect(liquidity?.value).toBe(2);
    expect(derivedRows.length).toBeGreaterThan(0);
  });

  it("writes no current ratio when the 1.01 or the 2.01 total is missing, even for an industrial company", () => {
    const lines = buildIndustrialLines().filter((line) => line.metric !== METRIC_OF.current_assets);
    const rows = DerivedMetricService.computeFundamentals(lines);

    expect(rows.some((row) => row.metric === "fundamental.liquidezcorrente")).toBe(false);
    expect(rows.some((row) => row.metric === "fundamental.margemliquida")).toBe(true);
  });

  it("treats a company with no statement line as no company to read: no row", () => {
    expect(DerivedMetricService.isFinancialInstitution([])).toBe(true);
    expect(DerivedMetricService.computeFundamentals([])).toStrictEqual([]);
  });
});
