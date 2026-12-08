import { describe, expect, it, vi } from "vitest";
import { GetQueryDocsOperation } from "@/Operations/GetQueryDocsOperation.ts";
import type { StoreColumnRow } from "@/Protocols/GetQueryDocsProtocol.ts";
import { QUERY_DOCS_TOPICS } from "@/Schemas/GetQueryDocsSchema.ts";

const FAKE_SECRET = "fake-secret-for-query-docs-0123456789";

const buildOperation = (readColumns: () => Promise<StoreColumnRow[]>): GetQueryDocsOperation => {
  return new GetQueryDocsOperation({ readColumns });
};

describe("GetQueryDocsOperation.execute()", () => {
  describe("when the topic is omitted", () => {
    it("answers with the index of the parts and does not read the store", async () => {
      const readColumns = vi.fn(() => Promise.resolve<StoreColumnRow[]>([]));

      const result = await buildOperation(readColumns).execute({});

      expect(result.isError).toBe(false);
      expect(QUERY_DOCS_TOPICS.filter((topic) => !result.message.includes(`- ${topic}: `))).toStrictEqual([]);
      expect(result.structuredResult).toStrictEqual({ topic: "overview", characterCount: result.message.length });
      expect(readColumns).not.toHaveBeenCalled();
    });
  });

  describe("when the topic is practices", () => {
    it("answers with the practices and does not read the store", async () => {
      const readColumns = vi.fn(() => Promise.resolve<StoreColumnRow[]>([]));

      const result = await buildOperation(readColumns).execute({ topic: "practices" });

      expect(result.isError).toBe(false);
      expect(result.message).toContain("Send one SELECT per call.");
      expect(result.structuredResult).toStrictEqual({ topic: "practices", characterCount: result.message.length });
      expect(readColumns).not.toHaveBeenCalled();
    });
  });

  describe("when the topic is tables", () => {
    it("answers with the tables the store reports", async () => {
      const readColumns = vi.fn(() => Promise.resolve<StoreColumnRow[]>([{ table_name: "asset_quotes", column_name: "close" }]));

      const result = await buildOperation(readColumns).execute({ topic: "tables" });

      expect(result.isError).toBe(false);
      expect(result.message).toContain("asset_quotes: Daily prices and volume");
      expect(result.structuredResult).toStrictEqual({ topic: "tables", characterCount: result.message.length });
      expect(readColumns).toHaveBeenCalledTimes(1);
    });

    it("refuses without the cause when the store cannot be read, so no local path leaks", async () => {
      const readColumns = (): Promise<StoreColumnRow[]> => {
        return Promise.reject(new Error(`cannot open /home/user/.cache/${FAKE_SECRET}.duckdb`));
      };

      const result = await buildOperation(readColumns).execute({ topic: "tables" });

      expect(result.isError).toBe(true);
      expect(result.message).toContain("cannot be read from the store now");
      expect(JSON.stringify(result)).not.toContain(FAKE_SECRET);
    });
  });
});
