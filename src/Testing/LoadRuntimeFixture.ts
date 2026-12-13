import { PdfToolsAdapter } from "@/Adapters/Pdf/PdfToolsAdapter.ts";
import type { LoadRuntime } from "@/Protocols/LoaderProtocol.ts";
import { DEFAULT_HEAVY_CONCURRENCY, DEFAULT_LOAD_CONCURRENCY } from "@/Schemas/EnvSchema.ts";
import { WorkQueueService } from "@/Services/WorkQueueService.ts";

export const buildHeavyQueueFixture = (): WorkQueueService => new WorkQueueService(DEFAULT_HEAVY_CONCURRENCY);

export const buildPdfToolsFixture = (): PdfToolsAdapter => new PdfToolsAdapter({ workQueue: buildHeavyQueueFixture() });

export const buildLoadRuntimeFixture = (loadSlots: number = DEFAULT_LOAD_CONCURRENCY): LoadRuntime => ({
  queue: new WorkQueueService(loadSlots),
  pdfTools: buildPdfToolsFixture(),
});
