import { describe, expect, it, vi } from "vitest";
import { GetGuideOperation } from "@/Operations/GetGuideOperation.ts";
import { GuideTexts } from "@/Guides/GuideTexts.ts";
import type { StoreColumnRow } from "@/Protocols/GetGuideProtocol.ts";
import { GUIDE_TOPICS } from "@/Schemas/GetGuideSchema.ts";

const FAKE_SECRET = "fake-secret-for-get-guide-0123456789";

const buildOperation = (readColumns: () => Promise<StoreColumnRow[]>): GetGuideOperation => {
  return new GetGuideOperation({ readColumns });
};

describe("GetGuideOperation.execute()", () => {
  it.each(GUIDE_TOPICS.filter((topic) => topic !== "tables"))("returns the text of the %s topic without reading the store", async (topic) => {
    const readColumns = vi.fn(() => Promise.resolve<StoreColumnRow[]>([]));

    const result = await buildOperation(readColumns).execute({ topic });

    expect(result).toStrictEqual({ isError: false, message: GuideTexts.build(topic) });
    expect(readColumns).not.toHaveBeenCalled();
  });

  it("answers the tables topic with the tables the store reports", async () => {
    const readColumns = vi.fn(() => Promise.resolve<StoreColumnRow[]>([{ table_name: "asset_quotes", column_name: "close" }]));

    const result = await buildOperation(readColumns).execute({ topic: "tables" });

    expect(result.isError).toBe(false);
    expect(result.message).toContain("asset_quotes: Daily prices and volume");
    expect(readColumns).toHaveBeenCalledTimes(1);
  });

  it("refuses the tables topic without the cause when the store cannot be read, so no local path leaks", async () => {
    const readColumns = (): Promise<StoreColumnRow[]> => {
      return Promise.reject(new Error(`cannot open /home/user/.cache/${FAKE_SECRET}.duckdb`));
    };

    const result = await buildOperation(readColumns).execute({ topic: "tables" });

    expect(result.isError).toBe(true);
    expect(result.message).toContain("cannot be read from the store now");
    expect(JSON.stringify(result)).not.toContain(FAKE_SECRET);
  });
});
