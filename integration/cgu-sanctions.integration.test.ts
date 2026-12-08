import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CguSanctionsAdapter } from "@/Adapters/Cgu/CguSanctionsAdapter.ts";
import { HttpAdapter } from "@/Adapters/Http/HttpAdapter.ts";
import { HttpFailureError } from "@/Errors/HttpFailureError.ts";

// Why: this test reaches the real CGU download host; it runs only where that host answers, and is reported as skipped elsewhere (ADR 0049).
const PROBE_TIMEOUT_MS = 5000;
const TIMEOUT_MS = 120000;
const LOOKBACK_DAYS = 10;
const BRASILIA_OFFSET_MS = 10800000;
const DAY_MS = 86400000;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const ABSENT_STATUSES: readonly number[] = [HTTP_FORBIDDEN, HTTP_NOT_FOUND];
const PETROBRAS_CNPJ = "33000167000101";
const PETROBRAS_ROOT = "33000167";
const DATASETS = ["CEIS", "CNEP"] as const;
const IS_REACHABLE = await fetch(`https://${CguSanctionsAdapter.HOST}/`, {
  method: "HEAD",
  signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
}).then(
  () => true,
  () => false,
);

const buildDayAt = (offset: number): string => {
  const shifted = new Date(Date.now() - BRASILIA_OFFSET_MS - offset * DAY_MS);
  const iso = shifted.toISOString();
  return iso.slice(0, iso.indexOf("T")).replaceAll("-", "");
};

const findLatestDay = async (
  http: HttpAdapter,
  dataset: string,
  folder: string,
  directory: string,
): Promise<string> => {
  // Why: the test downloads the newest file with the same lookback as the adapter, so it checks the file the adapter would read.
  for (let offset = 0; offset < LOOKBACK_DAYS; offset += 1) {
    const day = buildDayAt(offset);
    const url = `${CguSanctionsAdapter.BASE_URL}/PortalDaTransparencia/saida/${folder}/${day}_${dataset}.zip`;
    try {
      await http.downloadToFile(url, join(directory, `${day}_${dataset}.zip`));
      return day;
    } catch (error) {
      if (!(error instanceof HttpFailureError && ABSENT_STATUSES.includes(error.status ?? 0))) {
        throw error;
      }
    }
  }
  throw new Error(`no ${dataset} file in the last ${LOOKBACK_DAYS} days`);
};

describe.skipIf(!IS_REACHABLE)("CguSanctionsAdapter real files", () => {
  it("finds every column the mapping needs in the header of the latest CEIS and CNEP files", async () => {
    const prefix = join(tmpdir(), "cgu-integration-");
    const directory = mkdtempSync(prefix);
    try {
      const http = new HttpAdapter({
        allowedHosts: [CguSanctionsAdapter.HOST],
        maxBytes: CguSanctionsAdapter.MAX_FILE_BYTES,
        timeoutMs: TIMEOUT_MS,
      });
      for (const dataset of DATASETS) {
        const folder = dataset.toLowerCase();
        const day = await findLatestDay(http, dataset, folder, directory);
        const path = join(directory, `${day}_${dataset}.zip`);

        const headerNames = await CguSanctionsAdapter.readHeaderNames(path, dataset);

        expect(CguSanctionsAdapter.findMissingColumns(headerNames), dataset).toStrictEqual([]);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, TIMEOUT_MS);

  it("links the sanctions of Petrobras's CNPJ root in the latest files, and no other company", async () => {
    const prefix = join(tmpdir(), "cgu-integration-");
    const directory = mkdtempSync(prefix);
    try {
      const http = new HttpAdapter({
        allowedHosts: [CguSanctionsAdapter.HOST],
        maxBytes: CguSanctionsAdapter.MAX_FILE_BYTES,
        timeoutMs: TIMEOUT_MS,
      });
      const adapter = new CguSanctionsAdapter(http, () => Promise.resolve(PETROBRAS_CNPJ));

      const result = await adapter.fetchTables({ market: "BR", ticker: "PETR4", assetType: "stock" });

      expect((result.files ?? []).map((file) => file.dataset)).toStrictEqual(["cgu-ceis", "cgu-cnep"]);
      for (const row of result.tables.asset_sanctions ?? []) {
        const root = String(row.defendant_cnpj).slice(0, PETROBRAS_ROOT.length);
        expect(root).toBe(PETROBRAS_ROOT);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, TIMEOUT_MS);
});
