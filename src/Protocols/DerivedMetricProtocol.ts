export type DerivedName
  = "margem_bruta" | "margem_operacional" | "margem_liquida" | "roe" | "roa"
    | "divida_bruta" | "caixa" | "divida_liquida" | "divida_liquida_ebit"
    | "receita_cagr3" | "receita_cagr5" | "lucro_cagr3" | "lucro_cagr5";

export type DerivedUnit = "ratio" | "brl";

export type StatementLineName
  = "revenue" | "gross_profit" | "ebit" | "net_income"
    | "total_assets" | "equity" | "cash" | "short_investments" | "short_term_loans" | "long_term_loans";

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
