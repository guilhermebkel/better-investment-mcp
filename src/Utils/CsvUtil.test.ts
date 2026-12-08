import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { CsvUtil } from "@/Utils/CsvUtil.ts";

const collect = async (lines: string[]): Promise<Record<string, string>[]> => {
  const records: Record<string, string>[] = [];
  for await (const record of CsvUtil.readQuotedRecords(Readable.from(lines))) {
    records.push(record);
  }
  return records;
};

describe("CsvUtil.splitQuotedLine()", () => {
  it("keeps a separator inside a quoted field, and removes the quote marks", () => {
    expect(CsvUtil.splitQuotedLine(`"A";"B;C";D`)).toStrictEqual(["A", "B;C", "D"]);
  });

  it("reads two quote marks inside a quoted field as one", () => {
    expect(CsvUtil.splitQuotedLine(`"say ""hi"""`)).toStrictEqual([`say "hi"`]);
  });

  it("keeps an empty field as an empty text", () => {
    expect(CsvUtil.splitQuotedLine(`"A";;"C"`)).toStrictEqual(["A", "", "C"]);
  });

  it("refuses a quoted field that runs past the end of its line, and writes nothing for it", () => {
    expect(() => CsvUtil.splitQuotedLine(`"A;B`)).toThrow("a quoted field runs past the end of its line");
  });
});

describe("CsvUtil.readQuotedRecords()", () => {
  it("names each cell by the header, and keeps a quoted separator inside its column", async () => {
    const records = await collect([`"NOME";"OBSERVAÇÕES"`, `"Empresa X";"parte; em aberto"`]);

    expect(records).toStrictEqual([{ NOME: "Empresa X", OBSERVAÇÕES: "parte; em aberto" }]);
  });
});
