import { z } from "zod";
import type { Env } from "@/Protocols/EnvProtocol.ts";

const DEFAULT_CACHE_TTL_SECONDS = 86_400;
export const DEFAULT_BROWSER_CHANNEL = "chrome";
// Why: the owner's decision (ADR 0048): plain HTTP first, the browser only after a 403 from a source that has one.
export const DEFAULT_BROWSER_MODE: "off" | "on" | "auto" = "auto";

const OptionalTextSchema = z.string().optional().transform((text) => (text === undefined || text === "" ? undefined : text));

const LogLevelSchema = OptionalTextSchema.pipe(
  z.enum(["error", "warn", "info", "debug"], { error: "INVESTMENT_MCP_LOG_LEVEL must be error, warn, info or debug." }).optional(),
).transform((level) => level ?? "info");

// Why: the background threshold is the time a query waits for a load before it answers with the rows already stored.
export const DEFAULT_BACKGROUND_AFTER_SECONDS = 10;

// Why: the loads of all the queries share one queue (ADR 0058); four is the number of provider calls that run at once.
export const DEFAULT_LOAD_CONCURRENCY = 4;
// Why: the heavy tools (OCR, table reading, yfinance) run one at a time by default, each of them uses the CPU and the memory of a whole machine (ADR 0059).
export const DEFAULT_HEAVY_CONCURRENCY = 1;

export const DEFAULT_HTTP_HOST = "127.0.0.1";
export const DEFAULT_HTTP_PORT = 3100;
const MIN_HTTP_TOKEN_LENGTH = 8;

const TransportSchema = OptionalTextSchema.pipe(
  z.enum(["stdio", "http"], { error: "INVESTMENT_MCP_TRANSPORT must be stdio or http." }).optional(),
).transform((transport) => transport ?? "stdio");

// Why: the token is the only thing that stands between the HTTP port and the server, so a short one is refused at start.
const HttpTokenSchema = OptionalTextSchema.pipe(
  z.string()
    .min(MIN_HTTP_TOKEN_LENGTH, { error: `INVESTMENT_MCP_HTTP_TOKEN must be at least ${MIN_HTTP_TOKEN_LENGTH} characters.` })
    .optional(),
);

const parsePositiveInteger = (name: string, defaultValue: number) => z
  .string()
  .optional()
  .transform((text, context) => {
    if (text === undefined || text === "") {
      return defaultValue;
    }
    const parsed = Number.parseInt(text, 10);
    if (Number.isNaN(parsed) || parsed < 1 || String(parsed) !== text.trim()) {
      context.addIssue({ code: "custom", message: `${name} must be a positive integer.` });
      return z.NEVER;
    }
    return parsed;
  });

const BrowserModeSchema = OptionalTextSchema.pipe(
  z.enum(["off", "on", "auto"], { error: "INVESTMENT_MCP_BROWSER must be off, on or auto." }).optional(),
).transform((mode) => mode ?? DEFAULT_BROWSER_MODE);

const BrowserChannelSchema = OptionalTextSchema.transform((channel) => channel ?? DEFAULT_BROWSER_CHANNEL);

// Why: a headless browser is easier to block, so the default is a visible window, as the patchright README recommends.
const BrowserHeadlessSchema = OptionalTextSchema.pipe(
  z.enum(["true", "false"], { error: "INVESTMENT_MCP_BROWSER_HEADLESS must be true or false." }).optional(),
).transform((text) => text === "true");

// Why: the arguments are a comma-separated list, so one value can carry several flags; empty items are dropped.
const BrowserArgsSchema = OptionalTextSchema.transform((text) => (text === undefined
  ? []
  : text.split(",").map((argument) => argument.trim()).filter((argument) => argument !== "")));

export const RawEnvSchema: z.ZodType<Env> = z.object({
  INVESTMENT_MCP_LOG_LEVEL: LogLevelSchema,
  INVESTMENT_MCP_CACHE_DIR: OptionalTextSchema,
  INVESTMENT_MCP_CACHE_TTL_SECONDS: parsePositiveInteger("INVESTMENT_MCP_CACHE_TTL_SECONDS", DEFAULT_CACHE_TTL_SECONDS),
  INVESTMENT_MCP_BACKGROUND_AFTER_SECONDS: parsePositiveInteger("INVESTMENT_MCP_BACKGROUND_AFTER_SECONDS", DEFAULT_BACKGROUND_AFTER_SECONDS),
  INVESTMENT_MCP_LOAD_CONCURRENCY: parsePositiveInteger("INVESTMENT_MCP_LOAD_CONCURRENCY", DEFAULT_LOAD_CONCURRENCY),
  INVESTMENT_MCP_HEAVY_CONCURRENCY: parsePositiveInteger("INVESTMENT_MCP_HEAVY_CONCURRENCY", DEFAULT_HEAVY_CONCURRENCY),
  INVESTMENT_MCP_PYTHON: OptionalTextSchema,
  INVESTMENT_MCP_OCRMYPDF: OptionalTextSchema,
  INVESTMENT_MCP_QUOTES_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_DIVIDENDS_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_FUNDAMENTALS_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_STATEMENTS_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_FUND_DATA_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_FILINGS_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_DOCUMENTS_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_MACRO_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_TREASURY_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_PROCEEDINGS_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_SECTOR_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_COMPLAINTS_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_BANKING_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_NEWS_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_SANCTIONS_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_INDEX_MEMBERSHIP_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_EXPECTATIONS_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_IDENTIFIERS_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_REGISTRY_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_FX_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_FUND_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_DISCLOSURES_PROVIDER: OptionalTextSchema,
  INVESTMENT_MCP_TRANSPORT: TransportSchema,
  INVESTMENT_MCP_HTTP_HOST: OptionalTextSchema.transform((host) => host ?? DEFAULT_HTTP_HOST),
  INVESTMENT_MCP_HTTP_PORT: parsePositiveInteger("INVESTMENT_MCP_HTTP_PORT", DEFAULT_HTTP_PORT),
  INVESTMENT_MCP_HTTP_TOKEN: HttpTokenSchema,
  INVESTMENT_MCP_BROWSER: BrowserModeSchema,
  INVESTMENT_MCP_BROWSER_CHANNEL: BrowserChannelSchema,
  INVESTMENT_MCP_BROWSER_HEADLESS: BrowserHeadlessSchema,
  INVESTMENT_MCP_BROWSER_PROFILE_DIR: OptionalTextSchema,
  INVESTMENT_MCP_BROWSER_EXECUTABLE_PATH: OptionalTextSchema,
  INVESTMENT_MCP_BROWSER_ARGS: BrowserArgsSchema,
});
