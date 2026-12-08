import { z } from "zod";
import type { GetGuideInput, GuideTopic, StoreColumnRow } from "@/Protocols/GetGuideProtocol.ts";

// Why: the order is the order a model reads the topics in: the index first, then the store reference, then the query syntax.
export const GUIDE_TOPICS: readonly GuideTopic[] = ["overview", "tables", "metrics", "sql", "search", "sources", "analysis", "fre", "limits", "derived"];

export const GetGuideInputSchema: z.ZodType<GetGuideInput> = z.strictObject({
  topic: z.enum(GUIDE_TOPICS).describe(`The guide to read. One of: ${GUIDE_TOPICS.join(", ")}.`),
});

export const StoreColumnRowsSchema: z.ZodType<StoreColumnRow[]> = z.array(z.object({
  table_name: z.string(),
  column_name: z.string(),
}));
