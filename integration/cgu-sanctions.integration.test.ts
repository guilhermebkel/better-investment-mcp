import { describe, expect, it } from "vitest";
import { CguSanctionsAdapter } from "@/Adapters/Cgu/CguSanctionsAdapter.ts";
import { HttpAdapter } from "@/Adapters/Http/HttpAdapter.ts";

// Why: this test reaches the real CGU download host; it runs only where that host answers, and is reported as skipped elsewhere (ADR 0049).
const PROBE_TIMEOUT_MS = 5000;
const TIMEOUT_MS = 120000;
const PETROBRAS_CNPJ = "33000167000101";
const PETROBRAS_ROOT = "33000167";
const IS_REACHABLE = await fetch(`https://${CguSanctionsAdapter.HOST}/`, {
  method: "HEAD",
  signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
}).then(
  () => true,
  () => false,
);

describe.skipIf(!IS_REACHABLE)("CguSanctionsAdapter.fetchTables()", () => {
  it("downloads the latest CEIS and CNEP files and links only rows of the 8-digit CNPJ root", async () => {
    const http = new HttpAdapter({
      allowedHosts: [CguSanctionsAdapter.HOST],
      maxBytes: CguSanctionsAdapter.MAX_FILE_BYTES,
      timeoutMs: TIMEOUT_MS,
    });
    const adapter = new CguSanctionsAdapter(http, () => Promise.resolve(PETROBRAS_CNPJ));

    const result = await adapter.fetchTables({ market: "BR", ticker: "PETR4", assetType: "stock" });

    expect((result.files ?? []).map((file) => file.dataset)).toStrictEqual(["cgu-ceis", "cgu-cnep"]);
    for (const row of result.tables.asset_sanctions ?? []) {
      expect(String(row.defendant_cnpj).slice(0, PETROBRAS_ROOT.length)).toBe(PETROBRAS_ROOT);
    }
  }, TIMEOUT_MS);
});
