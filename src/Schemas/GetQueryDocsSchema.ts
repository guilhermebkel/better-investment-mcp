import { z } from "zod";
import type { GetQueryDocsInput, QueryDocsTopic, StoreColumnRow } from "@/Protocols/GetQueryDocsProtocol.ts";

export const QUERY_DOCS_TOPICS: readonly QueryDocsTopic[] = ["tables", "metrics", "examples", "practices", "failures", "loading", "gaps"];

export const GetQueryDocsInputSchema: z.ZodType<GetQueryDocsInput> = z.strictObject({
  topic: z.enum(QUERY_DOCS_TOPICS).optional()
    .describe(`The part to read. One of: ${QUERY_DOCS_TOPICS.join(", ")}. Omit it for the index of the parts.`),
});

export const StoreColumnRowsSchema: z.ZodType<StoreColumnRow[]> = z.array(z.object({
  table_name: z.string(),
  column_name: z.string(),
}));
