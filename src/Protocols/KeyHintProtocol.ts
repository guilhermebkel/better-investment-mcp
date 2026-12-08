export type KeyColumn = "metric" | "document_type" | "item" | "section" | "filing_id" | "asset_id";

export type KeyPair = {
  column: KeyColumn;
  value: string;
};
