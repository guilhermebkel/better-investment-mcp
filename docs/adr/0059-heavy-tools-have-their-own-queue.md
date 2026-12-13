# Heavy tools have their own queue

Date: 2026-12-13.

Status: accepted; implemented with this decision. It extends ADR 0058.

OCR of a scanned page (OCRmyPDF with Tesseract, ADR 0027), the reading of a PDF's tables (PyMuPDF) and a yfinance call (the library downloads a whole history) each use the CPU and the memory of a whole machine. The load queue (ADR 0058) counts each of them as one provider call, so four of them at once could take the machine of the server.

## Decision

- A second instance of `WorkQueueService`, the heavy queue, shared by the whole process. Its size is `INVESTMENT_MCP_HEAVY_CONCURRENCY`: a positive integer, 1 by default.
- Every OCR run and every table reading of `PdfToolsAdapter` takes a slot of the heavy queue; every library call of `YfinanceAdapter` takes one too. Each adapter receives the queue through its constructor and reads no variable for it.
- `McpRuntimeSurface` creates the heavy queue once. It passes it to `VendorCatalogService.buildRuntime` (the yfinance adapters) and to `PdfToolsAdapter.readFromEnvironment` (the PDF tools).
- The PDF tools reach the reading of a document through its arguments (`DocumentTextService`, `ZipDocumentService`, `FormReferenceService`, `DfpAttachmentService`, `PdfTextService`). `PdfTextService` has no default tool: a default would run OCR without the queue.
- A heavy run starts inside a slot of the load queue, the download and the extraction of one filing (ADR 0058). That is allowed: a heavy run never asks for the load queue, so the two cannot wait for each other. A test holds both queues at one slot and reads a scanned page.
- The timeout of a run (15 minutes for OCR, 2 for the tables, 3 for yfinance) starts when the run starts, not when it is queued.

## Consequences

- With the default, scanned pages of several filings are read one after another. A long scan delays the scans behind it; a query that waits for them reports the load as running (ADR 0022).
- The default of 1 is the safe value for a machine that runs the three tools; a larger machine can raise it.
- A deployment that does not install the tools is not affected: a missing tool fails at once and frees its slot.

## Alternatives

- One queue for loads and heavy tools: a single number would have to be large for the provider calls and small for OCR; two numbers keep each one honest.
- A limit per tool: the three tools compete for the same machine, so one limit is the right unit. A limit per tool can be added on top of this queue.
- The heavy tools outside any queue (as before): several filings in a query could start several OCR runs at once.
