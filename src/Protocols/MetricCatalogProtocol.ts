export type ClosedMetric
  = "fund.quota" | "fund.net_worth" | "fund.total_value" | "fund.subscriptions" | "fund.redemptions" | "fund.holders"
    | "macro.value"
    | "treasury.buy_rate" | "treasury.sell_rate" | "treasury.buy_unit_price" | "treasury.sell_unit_price" | "treasury.base_unit_price"
    | "fx.buy_rate" | "fx.sell_rate";

export type FiiColumn
  = "net_worth" | "liquidity_requirement" | "cash_available" | "government_bonds" | "corporate_bonds" | "fixed_income_funds"
    | "distributable_income" | "rental_revenue" | "property_sales_revenue" | "other_revenue" | "total_revenue"
    | "management_fee" | "performance_fee" | "property_acquisitions" | "other_expenses" | "total_expenses";

export type FundamentalName
  = "dy" | "p_l" | "p_vp" | "p_ebita" | "p_ebit" | "p_sr"
    | "p_ativo" | "p_capitlgiro" | "p_ativocirculante" | "ev_ebitda" | "ev_ebit" | "lpa"
    | "vpa" | "peg_Ratio" | "dividaliquida_patrimonioliquido" | "dividaliquida_ebitda" | "dividaliquida_ebit" | "patrimonio_ativo"
    | "passivo_ativo" | "liquidezcorrente" | "margembruta" | "margemebitda" | "margemebit" | "margemliquida"
    | "roe" | "roa" | "roic" | "giro_ativos" | "receitas_cagr5" | "lucros_cagr5";
