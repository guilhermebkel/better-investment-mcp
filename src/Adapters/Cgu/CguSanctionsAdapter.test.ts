import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CguSanctionsAdapter } from "@/Adapters/Cgu/CguSanctionsAdapter.ts";
import { HttpFailureError } from "@/Errors/HttpFailureError.ts";
import type { HttpPort } from "@/Protocols/HttpProtocol.ts";
import { ZipFixture } from "@/Testing/ZipFixture.ts";

// Why: every fixture below is synthetic (invented companies and sanctions); no test reads real CGU data.
const NOT_USED = "not used";
const FORBIDDEN = 403;
const SERVER_ERROR = 500;
const NOW = new Date("2026-12-08T12:00:00Z");
const BASE_URL = "https://cgu.example.test";
const MARKET = "BR";
const TICKER = "EXMP3";
const COMPANY_CNPJ = "12345678000190";
const BRANCH_CNPJ = "12345678000271";
const OTHER_CNPJ = "98765432000155";
const ASSET_ID = "BR:stock:EXMP3";
const LIST_HEADER = [
  "CPF OU CNPJ DO SANCIONADO",
  "NOME DO SANCIONADO",
  "CÓDIGO DA SANÇÃO",
  "CATEGORIA DA SANÇÃO",
  "DATA INÍCIO SANÇÃO",
  "DATA FINAL SANÇÃO",
  "DATA PUBLICAÇÃO",
  "ÓRGÃO SANCIONADOR",
  "ABRAGÊNCIA DA SANÇÃO",
  "FUNDAMENTAÇÃO LEGAL",
  "NÚMERO DO PROCESSO",
].join(";");

const buildLine = (cells: readonly string[]): string => cells.map((cell) => `"${cell}"`).join(";");

const buildCsv = (...rows: string[][]): string => [LIST_HEADER, ...rows.map(buildLine)].join("\r\n");

const SAMPLE_ROWS = [
  [COMPANY_CNPJ, "EMPRESA EXEMPLO S.A.", "1001", "Multa", "01/03/2024", "01/03/2026", "05/03/2024", "Orgao Alfa", "Nacional", "Lei 0", "PROC-1"],
  [BRANCH_CNPJ, "EMPRESA EXEMPLO FILIAL LTDA", "1002", "Inidoneidade", "10/06/2025", "", "12/06/2025", "Orgao Beta", "", "", ""],
  [OTHER_CNPJ, "OUTRA EMPRESA LTDA", "1003", "Multa", "01/01/2025", "01/01/2027", "02/01/2025", "Orgao Gama", "Nacional", "Lei 1", "PROC-9"],
];

type UrlToAnswer = Readonly<Record<string, Uint8Array | number>>;

type BuiltHttp = {
  http: HttpPort;
  urls: string[];
};

const buildHttp = (served: UrlToAnswer): BuiltHttp => {
  const urls: string[] = [];
  const http: HttpPort = {
    getText: () => Promise.reject(new Error(NOT_USED)),
    getBytes: () => Promise.reject(new Error(NOT_USED)),
    postForm: () => Promise.reject(new Error(NOT_USED)),
    getCookies: () => Promise.reject(new Error(NOT_USED)),
    downloadToFile: (url: string, filePath: string) => {
      urls.push(url);
      const answer = served[url];
      if (answer === undefined) {
        return Promise.reject(new HttpFailureError("the vendor answered with status 404", 404));
      }
      if (typeof answer === "number") {
        return Promise.reject(new HttpFailureError(`the vendor answered with status ${answer}`, answer));
      }
      writeFileSync(filePath, answer);
      return Promise.resolve(answer.byteLength);
    },
  };
  return { http, urls };
};

const buildZip = (csv: string, name = "sancoes.csv"): Uint8Array => ZipFixture.buildZipOf({ [name]: csv });

const buildUrl = (dataset: string, folder: string, day: string): string =>
  `${BASE_URL}/PortalDaTransparencia/saida/${folder}/${day}_${dataset}.zip`;

const resolveCnpj = (): Promise<string | undefined> => Promise.resolve(COMPANY_CNPJ);

type BuiltAdapter = {
  adapter: CguSanctionsAdapter;
  urls: string[];
};

const buildAdapter = (
  served: UrlToAnswer,
  lookup = resolveCnpj,
): BuiltAdapter => {
  const { http, urls } = buildHttp(served);
  const adapter = new CguSanctionsAdapter(http, lookup, () => NOW, BASE_URL);
  return { adapter, urls };
};

const LOOKUP_REQUEST = { market: MARKET, ticker: TICKER, assetType: "stock" } as const;

describe("CguSanctionsAdapter.fetchTables()", () => {
  it("links the sanctions of the company and of its branches by the 8-digit CNPJ root, and no other company", async () => {
    const served: UrlToAnswer = {
      [buildUrl("CEIS", "ceis", "20261208")]: buildZip(buildCsv(...SAMPLE_ROWS)),
      [buildUrl("CNEP", "cnep", "20261208")]: buildZip(buildCsv()),
    };
    const { adapter } = buildAdapter(served);

    const result = await adapter.fetchTables(LOOKUP_REQUEST);

    const linked = result.tables.asset_sanctions?.map((row) => [row.defendant_cnpj, row.sanction_code]);
    expect(linked).toStrictEqual([
      [COMPANY_CNPJ, "1001"],
      [BRANCH_CNPJ, "1002"],
    ]);
  });

  it("writes each row with its list, asset, dates in ISO form, and the file date", async () => {
    const served: UrlToAnswer = {
      [buildUrl("CEIS", "ceis", "20261208")]: buildZip(buildCsv(SAMPLE_ROWS[0] ?? [])),
      [buildUrl("CNEP", "cnep", "20261208")]: buildZip(buildCsv()),
    };
    const { adapter } = buildAdapter(served);

    const result = await adapter.fetchTables(LOOKUP_REQUEST);

    expect(result.tables.asset_sanctions?.[0]).toStrictEqual({
      asset_id: ASSET_ID,
      source_list: "CEIS",
      sanction_code: "1001",
      defendant_cnpj: COMPANY_CNPJ,
      defendant_name: "EMPRESA EXEMPLO S.A.",
      category: "Multa",
      sanctioning_body: "Orgao Alfa",
      scope: "Nacional",
      legal_basis: "Lei 0",
      process_number: "PROC-1",
      reference_time_start: "2024-03-01",
      reference_time_end: "2026-03-01",
      published_time: "2024-03-05",
      file_date: "2026-12-08",
    });
  });

  it("writes null for an empty end date and for empty optional columns", async () => {
    const served: UrlToAnswer = {
      [buildUrl("CEIS", "ceis", "20261208")]: buildZip(buildCsv(SAMPLE_ROWS[1] ?? [])),
      [buildUrl("CNEP", "cnep", "20261208")]: buildZip(buildCsv()),
    };
    const { adapter } = buildAdapter(served);

    const result = await adapter.fetchTables(LOOKUP_REQUEST);

    expect(result.tables.asset_sanctions?.[0]).toMatchObject({
      reference_time_end: null,
      scope: null,
      legal_basis: null,
      process_number: null,
    });
  });

  it("reads the scope under the spelling ABRANGÊNCIA too, when a file uses it", async () => {
    const header = LIST_HEADER.replace("ABRAGÊNCIA", "ABRANGÊNCIA");
    const served: UrlToAnswer = {
      [buildUrl("CEIS", "ceis", "20261208")]: buildZip([header, buildLine(SAMPLE_ROWS[0] ?? [])].join("\r\n")),
      [buildUrl("CNEP", "cnep", "20261208")]: buildZip(buildCsv()),
    };
    const { adapter } = buildAdapter(served);

    const result = await adapter.fetchTables(LOOKUP_REQUEST);

    expect(result.tables.asset_sanctions?.[0]).toMatchObject({ scope: "Nacional" });
  });

  it("reads the CNEP list too, with its own source_list and the same linking rule", async () => {
    const served: UrlToAnswer = {
      [buildUrl("CEIS", "ceis", "20261208")]: buildZip(buildCsv()),
      [buildUrl("CNEP", "cnep", "20261208")]: buildZip(buildCsv(SAMPLE_ROWS[2] ?? [])),
    };
    const { adapter } = buildAdapter(served, () => Promise.resolve(OTHER_CNPJ));

    const result = await adapter.fetchTables(LOOKUP_REQUEST);

    expect(result.tables.asset_sanctions).toHaveLength(1);
    expect(result.tables.asset_sanctions?.[0]).toMatchObject({ source_list: "CNEP", defendant_cnpj: OTHER_CNPJ });
  });

  it("tries older dates when the newest file answers 403 or 404, and records the file it used", async () => {
    const served: UrlToAnswer = {
      [buildUrl("CEIS", "ceis", "20261206")]: buildZip(buildCsv(SAMPLE_ROWS[0] ?? [])),
      [buildUrl("CEIS", "ceis", "20261208")]: FORBIDDEN,
      [buildUrl("CEIS", "ceis", "20261207")]: 404,
      [buildUrl("CNEP", "cnep", "20261208")]: FORBIDDEN,
      [buildUrl("CNEP", "cnep", "20261207")]: FORBIDDEN,
      [buildUrl("CNEP", "cnep", "20261206")]: buildZip(buildCsv()),
    };
    const { adapter, urls } = buildAdapter(served);

    const result = await adapter.fetchTables(LOOKUP_REQUEST);

    expect(urls.slice(0, 3)).toStrictEqual([
      buildUrl("CEIS", "ceis", "20261208"),
      buildUrl("CEIS", "ceis", "20261207"),
      buildUrl("CEIS", "ceis", "20261206"),
    ]);
    expect(result.tables.asset_sanctions?.[0]).toMatchObject({ source_list: "CEIS", file_date: "2026-12-06" });
    const fileUrls = result.files?.map((file) => file.url) ?? [];
    const expectedUrl = buildUrl("CEIS", "ceis", "20261206");
    expect(fileUrls).toContain(expectedUrl);
  });

  it("fails with no row written when no CEIS file exists in the last 10 days", async () => {
    const served: UrlToAnswer = Object.fromEntries(
      Array.from({ length: 10 }, (_, offset) => {
        const day = new Date(NOW.getTime() - offset * 86400000).toISOString().slice(0, 10).replaceAll("-", "");
        return [buildUrl("CEIS", "ceis", day), FORBIDDEN];
      }),
    );
    const { adapter, urls } = buildAdapter(served);

    await expect(adapter.fetchTables(LOOKUP_REQUEST)).rejects.toThrow(
      "no CEIS file was found in the last 10 days; no row was written",
    );
    expect(urls).toHaveLength(10);
  });

  it("does not skip a refused download that is not 403 or 404", async () => {
    const served: UrlToAnswer = { [buildUrl("CEIS", "ceis", "20261208")]: SERVER_ERROR };
    const { adapter, urls } = buildAdapter(served);

    await expect(adapter.fetchTables(LOOKUP_REQUEST)).rejects.toThrow("status 500");
    expect(urls).toHaveLength(1);
  });

  it("refuses a file whose layout has lost a required column, and writes no row", async () => {
    const csvWithoutName = [
      LIST_HEADER.replace("NOME DO SANCIONADO", "NOME"),
      buildLine(SAMPLE_ROWS[0] ?? []),
    ].join("\r\n");
    const served: UrlToAnswer = {
      [buildUrl("CEIS", "ceis", "20261208")]: buildZip(csvWithoutName),
      [buildUrl("CNEP", "cnep", "20261208")]: buildZip(buildCsv()),
    };
    const { adapter } = buildAdapter(served);

    await expect(adapter.fetchTables(LOOKUP_REQUEST)).rejects.toThrow(
      "the CGU CEIS file has no column \"NOME DO SANCIONADO\"",
    );
  });

  it("refuses a date that is not DD/MM/AAAA", async () => {
    const badDate = [...(SAMPLE_ROWS[0] ?? [])];
    badDate[4] = "2024-03-01";
    const served: UrlToAnswer = {
      [buildUrl("CEIS", "ceis", "20261208")]: buildZip(buildCsv(badDate)),
      [buildUrl("CNEP", "cnep", "20261208")]: buildZip(buildCsv()),
    };
    const { adapter } = buildAdapter(served);

    await expect(adapter.fetchTables(LOOKUP_REQUEST)).rejects.toThrow("is not DD/MM/AAAA");
  });

  it("reports a ticker with no CNPJ as unmapped and downloads nothing", async () => {
    const { adapter, urls } = buildAdapter({}, () => Promise.resolve(undefined));

    await expect(adapter.fetchTables(LOOKUP_REQUEST)).rejects.toThrow("unmapped: BR:EXMP3 is pending");
    expect(urls).toStrictEqual([]);
  });
});

describe("CguSanctionsAdapter.findMissingColumns()", () => {
  it("finds no missing column in a header with the spelling the CGU files use", () => {
    const header = LIST_HEADER.split(";");

    expect(CguSanctionsAdapter.findMissingColumns(header)).toStrictEqual([]);
  });

  it("names the scope when the header has no column of either spelling", () => {
    const header = LIST_HEADER.split(";").filter((column) => !column.includes("ABRAGÊNCIA"));
    const missing = CguSanctionsAdapter.findMissingColumns(header);

    expect(missing).toStrictEqual(["scope"]);
  });
});

describe("CguSanctionsAdapter.readHeaderNames()", () => {
  it("reads the header names of the CSV in a zip, without reading a row", async () => {
    const prefix = join(tmpdir(), "cgu-header-");
    const directory = mkdtempSync(prefix);
    try {
      const path = join(directory, "sample.zip");
      const sampleRow = SAMPLE_ROWS[0] ?? [];
      const csv = buildCsv(sampleRow);
      writeFileSync(path, buildZip(csv));

      const names = await CguSanctionsAdapter.readHeaderNames(path, "CEIS");

      expect(names).toContain("ABRAGÊNCIA DA SANÇÃO");
      expect(names).toHaveLength(LIST_HEADER.split(";").length);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
