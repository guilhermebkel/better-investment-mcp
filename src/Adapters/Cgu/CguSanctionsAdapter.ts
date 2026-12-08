import { join } from "node:path";
import { HttpFailureError } from "@/Errors/HttpFailureError.ts";
import type { LegalIdLookup } from "@/Protocols/CvmProtocol.ts";
import type { HttpPort } from "@/Protocols/HttpProtocol.ts";
import type { ProviderFile, ProviderRequest, ProviderResult, ProviderRow } from "@/Protocols/ProviderProtocol.ts";
import type {
  SanctionsColumnToText,
  SanctionsLink,
  SanctionsProvider,
} from "@/Protocols/SanctionsProviderProtocol.ts";
import { AssetIdUtil } from "@/Utils/AssetIdUtil.ts";
import { CsvUtil } from "@/Utils/CsvUtil.ts";
import { CvmUtil } from "@/Utils/CvmUtil.ts";
import { TempFileUtil } from "@/Utils/TempFileUtil.ts";
import { ZipFileUtil } from "@/Utils/ZipFileUtil.ts";

const LOOKBACK_DAYS = 10;
// Why: UTC-3 (Brasilia) in milliseconds, and one day in milliseconds.
const BRASILIA_OFFSET_MS = 10800000;
const DAY_MS = 86400000;
const CNPJ_LENGTH = 14;
const CNPJ_ROOT_LENGTH = 8;
const DATE_NON_DIGITS = /-/gu;
const BRAZILIAN_DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/u;
const CSV_SUFFIX = ".csv";
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const ABSENT_STATUSES: readonly number[] = [HTTP_FORBIDDEN, HTTP_NOT_FOUND];
// Why: the CEIS file is about 3 MB zipped and 33 MB as CSV; 104857600 bytes (100 MiB) leaves room for growth without reading an unbounded file.
const MAX_FILE_BYTES = 104857600;
// Why: a CGU column is read by its name, from the header of the file; a column the file does not have fails the load.
const requiredFieldToColumn = {
  defendant_cnpj: "CPF OU CNPJ DO SANCIONADO",
  defendant_name: "NOME DO SANCIONADO",
  sanction_code: "CÓDIGO DA SANÇÃO",
  category: "CATEGORIA DA SANÇÃO",
  reference_time_start: "DATA INÍCIO SANÇÃO",
  reference_time_end: "DATA FINAL SANÇÃO",
  published_time: "DATA PUBLICAÇÃO",
  sanctioning_body: "ÓRGÃO SANCIONADOR",
} as const;
// Why: these three are read when the file has them; a file without one of them gives null in that column, never a guessed value.
// Why: the real CEIS and CNEP files of 2026-12-07 spell the scope column "ABRAGÊNCIA" (one N, as the CGU wrote it); both spellings are read.
const optionalFieldToColumns = {
  scope: ["ABRANGÊNCIA DA SANÇÃO", "ABRAGÊNCIA DA SANÇÃO"],
  legal_basis: ["FUNDAMENTAÇÃO LEGAL"],
  process_number: ["NÚMERO DO PROCESSO"],
} as const;

export class CguSanctionsAdapter implements SanctionsProvider {
  static readonly VENDOR = "cgu";
  static readonly HOST = "dadosabertos-download.cgu.gov.br";
  static readonly BASE_URL = `https://${CguSanctionsAdapter.HOST}`;
  static readonly MAX_FILE_BYTES = MAX_FILE_BYTES;

  readonly category = "sanctions";
  readonly vendor = CguSanctionsAdapter.VENDOR;
  readonly markets = ["BR"] as const;
  readonly assetTypes = ["stock"] as const;

  private readonly http: HttpPort;
  private readonly resolveCnpj: LegalIdLookup;
  private readonly now: () => Date;
  private readonly baseUrl: string;

  constructor(
    http: HttpPort,
    resolveCnpj: LegalIdLookup,
    now: () => Date = () => new Date(),
    baseUrl: string = CguSanctionsAdapter.BASE_URL,
  ) {
    this.http = http;
    this.resolveCnpj = resolveCnpj;
    this.now = now;
    this.baseUrl = baseUrl;
  }

  async fetchTables(request: ProviderRequest): Promise<ProviderResult> {
    const cnpj = await this.resolveCnpj(request.market, request.ticker);
    if (cnpj === undefined) {
      throw new Error(CvmUtil.buildUnmappedMessage(request.market, request.ticker));
    }
    // Why: a sanction is linked to a stock by the 8-digit root of the CNPJ (ADR 0032, D6), so a branch of the same company is matched.
    const root = CvmUtil.readDigits(cnpj).slice(0, CNPJ_ROOT_LENGTH);
    const assetId = AssetIdUtil.build({ market: request.market, assetType: "stock", code: request.ticker });
    const files: ProviderFile[] = [];
    const ceis = await this.readList("CEIS", { assetId, root }, files);
    const cnep = await this.readList("CNEP", { assetId, root }, files);
    return {
      source: CguSanctionsAdapter.VENDOR,
      tables: { asset_sanctions: [...ceis, ...cnep] },
      files,
    };
  }

  private async readList(
    dataset: string,
    link: SanctionsLink,
    files: ProviderFile[],
  ): Promise<ProviderRow[]> {
    const folder = dataset.toLowerCase();
    for (let offset = 0; offset < LOOKBACK_DAYS; offset += 1) {
      const day = this.readDayAt(offset);
      const stem = `${day.replace(DATE_NON_DIGITS, "")}_${dataset}`;
      const url = `${this.baseUrl}/PortalDaTransparencia/saida/${folder}/${stem}.zip`;
      const rows = await TempFileUtil.runInTempDir(async (directory) => {
        const path = join(directory, `${stem}.zip`);
        try {
          await this.http.downloadToFile(url, path);
        } catch (error) {
          // Why: a date with no file answers 403 (AccessDenied) on this CDN, so an absent file and a refused one look the same; the next older date is tried.
          if (error instanceof HttpFailureError && ABSENT_STATUSES.includes(error.status ?? 0)) {
            return undefined;
          }
          throw error;
        }
        const fileRecord = await CvmUtil.buildFileRecord(url, `cgu-${folder}`, Number.parseInt(day, 10), path);
        files.push(fileRecord);
        return CguSanctionsAdapter.readRows(path, dataset, link, day);
      });
      if (rows !== undefined) {
        return rows;
      }
    }
    throw new Error(`no ${dataset} file was found in the last ${LOOKBACK_DAYS} days; no row was written`);
  }

  private readDayAt(offset: number): string {
    const shifted = new Date(this.now().getTime() - BRASILIA_OFFSET_MS - offset * DAY_MS);
    const iso = shifted.toISOString();
    return iso.slice(0, iso.indexOf("T"));
  }

  static async readRows(
    zipPath: string,
    dataset: string,
    link: SanctionsLink,
    fileDay: string,
  ): Promise<ProviderRow[]> {
    const entryName = await CguSanctionsAdapter.findCsvEntry(zipPath, dataset);
    const lines = CvmUtil.readLines(await ZipFileUtil.openEntry(zipPath, entryName), "windows-1252");
    const records = CsvUtil.readQuotedRecords(lines);
    const rows: ProviderRow[] = [];
    let hasChecked = false;
    for await (const record of records) {
      if (!hasChecked) {
        CguSanctionsAdapter.checkColumns(record, dataset);
        hasChecked = true;
      }
      const digits = CvmUtil.readDigits(record[requiredFieldToColumn.defendant_cnpj] ?? "");
      if (digits.length !== CNPJ_LENGTH || digits.slice(0, CNPJ_ROOT_LENGTH) !== link.root) {
        continue;
      }
      const row = CguSanctionsAdapter.buildRow(record, dataset, link.assetId, digits, fileDay);
      rows.push(row);
    }
    return rows;
  }

  static async readHeaderNames(zipPath: string, dataset: string): Promise<string[]> {
    // Why: the header is read on its own so a test can check the real file's columns against this mapping, without loading any row.
    const entryName = await CguSanctionsAdapter.findCsvEntry(zipPath, dataset);
    const lines = CvmUtil.readLines(await ZipFileUtil.openEntry(zipPath, entryName), "windows-1252");
    for await (const line of lines) {
      return CsvUtil.splitQuotedLine(line);
    }
    return [];
  }

  static findMissingColumns(headerNames: readonly string[]): string[] {
    // Why: lists every column the mapping needs that the header does not have, so a misspelt column is found, not silently read as null.
    const missing: string[] = Object.values(requiredFieldToColumn).filter((column) => !headerNames.includes(column));
    for (const [field, aliases] of Object.entries(optionalFieldToColumns)) {
      if (!aliases.some((alias) => headerNames.includes(alias))) {
        missing.push(field);
      }
    }
    return missing;
  }

  private static async findCsvEntry(zipPath: string, dataset: string): Promise<string> {
    const entries = await ZipFileUtil.listEntries(zipPath);
    const entry = entries.find((candidate) => candidate.name.toLowerCase().endsWith(CSV_SUFFIX));
    if (entry === undefined) {
      throw new Error(`the CGU ${dataset} file has no CSV entry; no row was written`);
    }
    return entry.name;
  }

  private static readOptional(record: SanctionsColumnToText, aliases: readonly string[]): string | undefined {
    const alias = aliases.find((candidate) => record[candidate] !== undefined);
    return alias === undefined ? undefined : record[alias];
  }

  private static checkColumns(record: SanctionsColumnToText, dataset: string): void {
    for (const column of Object.values(requiredFieldToColumn)) {
      if (record[column] === undefined) {
        throw new Error(`the CGU ${dataset} file has no column "${column}"; the file layout changed, so no row was written`);
      }
    }
  }

  private static buildRow(
    record: SanctionsColumnToText,
    dataset: string,
    assetId: string,
    digits: string,
    fileDay: string,
  ): ProviderRow {
    return {
      asset_id: assetId,
      source_list: dataset,
      sanction_code: CguSanctionsAdapter.readCode(record, dataset),
      defendant_cnpj: digits,
      defendant_name: CsvUtil.readText(record[requiredFieldToColumn.defendant_name]),
      category: CsvUtil.readText(record[requiredFieldToColumn.category]),
      sanctioning_body: CsvUtil.readText(record[requiredFieldToColumn.sanctioning_body]),
      scope: CsvUtil.readText(CguSanctionsAdapter.readOptional(record, optionalFieldToColumns.scope)),
      legal_basis: CsvUtil.readText(CguSanctionsAdapter.readOptional(record, optionalFieldToColumns.legal_basis)),
      process_number: CsvUtil.readText(CguSanctionsAdapter.readOptional(record, optionalFieldToColumns.process_number)),
      reference_time_start: CguSanctionsAdapter.readDate(record[requiredFieldToColumn.reference_time_start]),
      reference_time_end: CguSanctionsAdapter.readDate(record[requiredFieldToColumn.reference_time_end]),
      published_time: CguSanctionsAdapter.readDate(record[requiredFieldToColumn.published_time]),
      file_date: fileDay,
    };
  }

  private static readCode(record: SanctionsColumnToText, dataset: string): string {
    const code = CsvUtil.readText(record[requiredFieldToColumn.sanction_code]);
    if (code === null) {
      // Why: the code is part of the row key, so a row without one is refused rather than written with a guessed key.
      throw new Error(`the CGU ${dataset} file has a sanction without a code; no row was written`);
    }
    return code;
  }

  private static readDate(value: string | undefined): string | null {
    const text = CsvUtil.readText(value);
    if (text === null) {
      return null;
    }
    const match = BRAZILIAN_DATE.exec(text);
    if (match === null) {
      throw new Error(`the CGU file has a date that is not DD/MM/AAAA: ${text}; no row was written`);
    }
    return `${match[3]}-${match[2]}-${match[1]}`;
  }
}
