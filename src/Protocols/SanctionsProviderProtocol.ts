import type { ProviderPort } from "@/Protocols/ProviderProtocol.ts";

export type SanctionsProvider = ProviderPort<"sanctions">;

export type SanctionsColumnToText = Record<string, string>;

export type SanctionsLink = {
  assetId: string;
  root: string;
};
