export type DerivedName
  = "divida_bruta" | "caixa" | "divida_liquida" | "receita_cagr3" | "lucro_cagr3";

export type RemovedDerivedMetric
  = "derived.margem_bruta" | "derived.margem_operacional" | "derived.margem_liquida" | "derived.roe" | "derived.roa"
    | "derived.divida_liquida_ebit" | "derived.receita_cagr5" | "derived.lucro_cagr5";

export type DerivedUnit = "ratio" | "brl";

export type StatementLineName
  = "revenue" | "gross_profit" | "ebit" | "net_income" | "net_income_controllers"
    | "current_assets" | "current_liabilities" | "equity" | "equity_non_controlling"
    | "cash" | "short_investments" | "short_term_loans" | "long_term_loans";

export type FallbackFundamentalName
  = "margemliquida" | "margembruta" | "margemebit" | "roe" | "liquidezcorrente"
    | "dividaliquida_ebit" | "dividaliquida_patrimonioliquido" | "receitas_cagr5" | "lucros_cagr5";

export type NamedFallbackValue = [FallbackFundamentalName, number | undefined];

export type GrowthFundamentalName = "receitas_cagr5" | "lucros_cagr5";

export type FallbackRow = {
  metric: string;
  start: string;
  end: string;
  value: number;
  unit: "derived_from_cvm";
  version: number | null;
};

export type StatementLine = {
  metric: string;
  start: string;
  end: string;
  value: number;
  version: number | null;
};

export type StatementPeriod = {
  start: string;
  end: string;
  lineToValue: Partial<Record<StatementLineName, number>>;
  version: number | null;
};

export type NamedValue = [DerivedName, number | undefined];

export type GrowthRule = {
  name: DerivedName;
  line: StatementLineName;
  years: number;
};

export type DerivedRow = {
  metric: string;
  start: string;
  end: string;
  value: number;
  unit: DerivedUnit;
  version: number | null;
};
