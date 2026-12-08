export type DerivedName
  = "divida_bruta" | "caixa" | "divida_liquida" | "receita_cagr3" | "lucro_cagr3";

export type RemovedDerivedMetric
  = "derived.margem_bruta" | "derived.margem_operacional" | "derived.margem_liquida" | "derived.roe" | "derived.roa"
    | "derived.divida_liquida_ebit" | "derived.receita_cagr5" | "derived.lucro_cagr5";

export type DerivedUnit = "ratio" | "brl";

export type StatementLineName
  = "revenue" | "net_income" | "cash" | "short_investments" | "short_term_loans" | "long_term_loans";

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
