import { describe, expect, it } from "vitest";
import { z } from "zod";
import { GuideTexts } from "@/Guides/GuideTexts.ts";
import type { OperationDependencies } from "@/Protocols/OperationProtocol.ts";
import { GUIDE_TOPICS } from "@/Schemas/GetGuideSchema.ts";
import { QUERY_DOCS_TOPICS } from "@/Schemas/GetQueryDocsSchema.ts";
import { QUERY_SQL_MAX_CHARS } from "@/Schemas/QuerySqlSchema.ts";
import { QueryDocsService } from "@/Services/QueryDocsService.ts";
import { McpServerSurface } from "@/Surfaces/McpServerSurface.ts";
import { OperationManifestSurface } from "@/Surfaces/OperationManifestSurface.ts";

const UNUSED_DEPENDENCIES: OperationDependencies = {
  querySql: {
    guard: { checkSql: () => Promise.resolve({ isAccepted: true, requirements: [], filters: [] }) },
    loader: { ensure: () => Promise.resolve([]) },
    openReader: () => Promise.reject(new Error("not used by the manifest test")),
  },
  overview: { cacheTtlSeconds: 60, readLoaded: () => Promise.resolve([]) },
  queryDocs: { readColumns: () => Promise.resolve([]) },
  notifyLoadFinish: { jobs: { subscribe: () => "unknown" }, callback: { post: () => Promise.resolve() } },
};

describe("OperationManifestSurface.listOperations()", () => {
  it("lists the five tools: four read-only ones and notify_load_finish (ADR 0028)", () => {
    const toolNames = OperationManifestSurface.listOperations(UNUSED_DEPENDENCIES).map((operation) => {
      return OperationManifestSurface.formatToolName(operation.name);
    });

    expect(toolNames).toStrictEqual(["get_query_docs", "get_overview", "get_guide", "query_sql", "notify_load_finish"]);
  });

  it("starts the description of every read-only tool with Read-only.", () => {
    const readOnly = OperationManifestSurface.listOperations(UNUSED_DEPENDENCIES)
      .filter((operation) => operation.annotations.readOnlyHint);

    expect(readOnly.map((operation) => operation.description.startsWith("Read-only."))).toStrictEqual([true, true, true, true]);
  });

  it("marks notify_load_finish as not read-only, and says what it sends", () => {
    const notify = OperationManifestSurface.listOperations(UNUSED_DEPENDENCIES).find((operation) => operation.name === "notifyLoadFinish");

    expect(notify?.annotations.readOnlyHint).toBe(false);
    expect(notify?.description).toContain("POST");
  });
});

describe("OperationManifestSurface.formatToolName()", () => {
  it("turns a camelCase operation name into the snake_case tool name", () => {
    expect(OperationManifestSurface.formatToolName("querySql")).toBe("query_sql");
  });

  it("declares the annotations of every tool in one place (AC5)", () => {
    const annotations = Object.fromEntries(OperationManifestSurface.listOperations(UNUSED_DEPENDENCIES)
      .map((operation) => [operation.name, operation.annotations]));

    expect(annotations).toStrictEqual({
      getGuide: { readOnlyHint: true, idempotentHint: true, openWorldHint: false, destructiveHint: false },
      getQueryDocs: { readOnlyHint: true, idempotentHint: true, openWorldHint: false, destructiveHint: false },
      getOverview: { readOnlyHint: true, idempotentHint: true, openWorldHint: false, destructiveHint: false },
      querySql: { readOnlyHint: true, idempotentHint: true, openWorldHint: true, destructiveHint: false },
      notifyLoadFinish: { readOnlyHint: false, idempotentHint: false, openWorldHint: true, destructiveHint: false },
    });
  });

  // Why: the prompt rules of docs/prompt-standards.md and docs/mcp-standards.md that are marked (test). The ceiling is today's worst description (454 characters); a longer one goes to a guide topic.
  const TOOL_DESCRIPTION_CEILING = 454;
  const SHARED_SENTENCE_WORDS = 12;
  const FILE_PATTERN = /\b[\w-]+\.(?:ts|md|mjs|json|txt|html)\b|\b(?:src|docs|site|scripts|integration)\//u;
  const OPERATION_NAME_PATTERN = /\b(?:get_\w+|query_sql|notify_load_finish)\b/gu;
  const SENTINEL_DEFAULT_PATTERN = /"default":"(?:undefined|null)?"/u;
  const FENCED_BLOCK_PATTERN = /```[\s\S]*?```/gu;

  const LISTED_OPERATIONS = OperationManifestSurface.listOperations(UNUSED_DEPENDENCIES);
  const TOOL_NAMES = LISTED_OPERATIONS.map((operation) => OperationManifestSurface.formatToolName(operation.name));

  type PromptAsset = {
    name: string;
    text: string;
  };

  const readPromptAssets = (): PromptAsset[] => {
    const descriptions = LISTED_OPERATIONS.map((operation) => ({ name: `description of ${operation.name}`, text: operation.description }));
    const guides = GUIDE_TOPICS.map((topic) => ({ name: `guide ${topic}`, text: GuideTexts.topicToText[topic] }));
    const parts = QUERY_DOCS_TOPICS
      .filter((topic) => topic !== "tables")
      .map((topic) => ({ name: `query docs ${topic}`, text: QueryDocsService.buildTopic(topic, []) }));
    return [{ name: "instructions", text: McpServerSurface.INSTRUCTIONS }, ...descriptions, ...guides, ...parts];
  };

  const readSentences = (text: string): string[] => {
    return text
      .replace(FENCED_BLOCK_PATTERN, "")
      .split(/(?<=[.!?])\s+|\n+/u)
      .map((sentence) => sentence.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").trim().split(/\s+/u).join(" "))
      .filter((sentence) => sentence.split(" ").length >= SHARED_SENTENCE_WORDS);
  };

  describe("OperationManifestSurface.listOperations()", () => {
    it.each(LISTED_OPERATIONS.map((operation) => [operation.name, operation.description] as const))(
      "%s names no guide topic and no file in its description (prompt-standards)",
      (_name, description) => {
        const quoted = GUIDE_TOPICS.filter((topic) => [`\`${topic}\``, `"${topic}"`, `'${topic}'`].some((text) => description.includes(text)));

        expect(quoted).toStrictEqual([]);
        expect(description).not.toMatch(FILE_PATTERN);
      },
    );

    it("keeps every description within the ceiling of today's worst case (mcp-standards)", () => {
      const lengths = LISTED_OPERATIONS.map((operation) => operation.description.length);

      expect(Math.max(...lengths)).toBeLessThanOrEqual(TOOL_DESCRIPTION_CEILING);
    });

    it("names only operations that exist, in every prompt asset (prompt-standards)", () => {
      const named = readPromptAssets().flatMap((asset) => {
        return [...asset.text.matchAll(OPERATION_NAME_PATTERN)].map((match) => match[0]);
      });

      expect(named.filter((name) => !TOOL_NAMES.includes(name))).toStrictEqual([]);
    });

    it("shares no sentence of 12 or more words between two prompt assets (prompt-standards)", () => {
      const sentenceToAssetNames = new Map<string, Set<string>>();
      const assets = readPromptAssets();
      for (const asset of assets) {
        for (const sentence of readSentences(asset.text)) {
          sentenceToAssetNames.set(sentence, (sentenceToAssetNames.get(sentence) ?? new Set<string>()).add(asset.name));
        }
      }
      const shared = [...sentenceToAssetNames].filter(([, owners]) => owners.size > 1).map(([sentence]) => sentence);

      expect(shared).toStrictEqual([]);
    });

    it.each(LISTED_OPERATIONS.map((operation) => [operation.name, operation.inputSchema] as const))(
      "%s has no optional field that defaults to a sentinel string (mcp-standards)",
      (_name, inputSchema) => {
        const schemaText = JSON.stringify(z.toJSONSchema(inputSchema));
        expect(schemaText).not.toMatch(SENTINEL_DEFAULT_PATTERN);
      },
    );

    it("keeps the SQL text within its maximum length in the schema (mcp-standards)", () => {
      const schemas = Object.fromEntries(LISTED_OPERATIONS.map((operation) => {
        return [operation.name, z.toJSONSchema(operation.inputSchema)];
      }));

      expect(schemas).toMatchObject({ querySql: { properties: { sql: { maxLength: QUERY_SQL_MAX_CHARS } } } });
    });
  });
});
