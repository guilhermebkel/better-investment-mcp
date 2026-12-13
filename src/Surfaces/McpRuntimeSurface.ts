import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CallbackAdapter } from "@/Adapters/Callback/CallbackAdapter.ts";
import type { Env } from "@/Protocols/EnvProtocol.ts";
import { DEFAULT_BACKGROUND_AFTER_SECONDS, DEFAULT_LOAD_CONCURRENCY } from "@/Schemas/EnvSchema.ts";
import { StoreColumnRowsSchema } from "@/Schemas/GetGuideSchema.ts";
import { LoadJobService } from "@/Services/LoadJobService.ts";
import { LoaderService } from "@/Services/LoaderService.ts";
import { ProviderRegistryService } from "@/Services/ProviderRegistryService.ts";
import { StoreGuideService } from "@/Services/StoreGuideService.ts";
import { SqlGuardService } from "@/Services/SqlGuardService.ts";
import { StoreService } from "@/Services/StoreService.ts";
import { VendorCatalogService } from "@/Services/VendorCatalogService.ts";
import { WorkQueueService } from "@/Services/WorkQueueService.ts";
import { McpServerSurface } from "@/Surfaces/McpServerSurface.ts";

const MS_PER_SECOND = 1000;
const LOADED_QUERY = "SELECT asset_id, category, CAST(first_date AS VARCHAR) AS first_date, CAST(last_date AS VARCHAR) AS last_date, CAST(expires_at AS VARCHAR) AS expires_at FROM asset_coverage ORDER BY asset_id, category";

export class McpRuntimeSurface {
  static async open(env: Env): Promise<{
    buildMcpServer: () => McpServer;
    close: () => Promise<void>;
  }> {
    // Why: the store, the providers and the load jobs are opened once per process, and every MCP server (one per HTTP session) shares them.
    const store = await StoreService.open(env);
    const vendors = VendorCatalogService.buildRuntime(env);
    const registry = new ProviderRegistryService(env, vendors.catalog);
    // Why: one queue for every load of the process, so the limit holds across the queries that run at once (ADR 0058).
    const workQueue = new WorkQueueService(env.INVESTMENT_MCP_LOAD_CONCURRENCY ?? DEFAULT_LOAD_CONCURRENCY);
    const loader = new LoaderService(store, registry, workQueue);
    const jobs = new LoadJobService(loader);
    const backgroundAfterSeconds = env.INVESTMENT_MCP_BACKGROUND_AFTER_SECONDS ?? DEFAULT_BACKGROUND_AFTER_SECONDS;
    const dependencies = {
      querySql: {
        loader,
        jobs,
        guard: new SqlGuardService(store.writer),
        openReader: () => store.openReader(),
        backgroundAfterMs: backgroundAfterSeconds * MS_PER_SECOND,
        ensureSearchIndex: () => loader.ensureSearchIndex(),
      },
      notifyLoadFinish: {
        jobs,
        callback: new CallbackAdapter(),
      },
      guide: {
        readColumns: async () => {
          const reader = await store.openReader();
          try {
            return StoreColumnRowsSchema.parse(await reader.readRows(StoreGuideService.COLUMNS_SQL));
          } finally {
            reader.close();
          }
        },
      },
      overview: {
        cacheTtlSeconds: env.INVESTMENT_MCP_CACHE_TTL_SECONDS,
        readLoaded: async () => {
          const reader = await store.openReader();
          try {
            return await reader.readRows(LOADED_QUERY);
          } finally {
            reader.close();
          }
        },
      },
    };
    return { buildMcpServer: () => McpServerSurface.build(dependencies), close: vendors.close };
  }
}
