import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PdfToolsAdapter } from "@/Adapters/Pdf/PdfToolsAdapter.ts";
import { WorkQueueService } from "@/Services/WorkQueueService.ts";
import { buildHeavyQueueFixture } from "@/Testing/LoadRuntimeFixture.ts";

const FAKE_OCR = join(import.meta.dirname, "..", "..", "Testing", "fixtures", "pdf", "fake-ocrmypdf.sh");
const GATED_OCR = join(import.meta.dirname, "..", "..", "Testing", "fixtures", "pdf", "gated-ocrmypdf.sh");
const MISSING = "definitely-not-installed-here";
const GATE_FILE = "gate";
const START_LOG = "started";
const SETTLE_TURNS = 20;
const SCAN_BYTES = new Uint8Array([1, 2, 3]);

const waitForRuns = async (): Promise<void> => {
  for (let turn = 0; turn < SETTLE_TURNS; turn += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
};

describe("PdfToolsAdapter.runOcr()", () => {
  it("passes the bytes through the OCR command and returns what it prints", async () => {
    const fixture = join(import.meta.dirname, "..", "..", "Testing", "fixtures", "pdf", "blank-page-sample.pdf");
    const pdf = new Uint8Array(readFileSync(fixture));

    const adapter = new PdfToolsAdapter({ ocrmypdf: FAKE_OCR, workQueue: buildHeavyQueueFixture() });
    const result = await adapter.runOcr(pdf);

    const same = Buffer.from(result).equals(Buffer.from(pdf));
    expect(same).toBe(true);
  });

  it("names the installation when the OCR command is missing", async () => {
    const adapter = new PdfToolsAdapter({ ocrmypdf: MISSING, workQueue: buildHeavyQueueFixture() });

    await expect(adapter.runOcr(new Uint8Array([1]))).rejects.toThrow("ocrmypdf is not installed");
  });

  it("gives the slot back when an OCR run fails, so the next scan runs", async () => {
    const workQueue = new WorkQueueService(1);
    const failing = new PdfToolsAdapter({ ocrmypdf: MISSING, workQueue });
    const working = new PdfToolsAdapter({ ocrmypdf: FAKE_OCR, workQueue });

    await expect(failing.runOcr(SCAN_BYTES)).rejects.toThrow("ocrmypdf is not installed");
    const result = await working.runOcr(SCAN_BYTES);

    const same = Buffer.from(result).equals(Buffer.from(SCAN_BYTES));
    expect(same).toBe(true);
  });

  describe("when two scans are read at the same time with one heavy slot", () => {
    let gateDirectory: string;
    const countStarts = (): number => {
      const logPath = join(gateDirectory, START_LOG);
      return existsSync(logPath) ? readFileSync(logPath, "utf8").split("\n").filter((line) => line !== "").length : 0;
    };

    beforeEach(() => {
      const gatePrefix = join(tmpdir(), "pdf-tools-gate-");
      gateDirectory = mkdtempSync(gatePrefix);
      process.env.FAKE_OCR_GATE_DIR = gateDirectory;
    });

    afterEach(() => {
      delete process.env.FAKE_OCR_GATE_DIR;
      rmSync(gateDirectory, { recursive: true, force: true });
    });

    it("starts the second OCR run only after the first has finished", async () => {
      const adapter = new PdfToolsAdapter({ ocrmypdf: GATED_OCR, workQueue: new WorkQueueService(1) });

      const first = adapter.runOcr(SCAN_BYTES);
      const second = adapter.runOcr(SCAN_BYTES);
      await vi.waitFor(() => {
        expect(countStarts()).toBe(1);
      });
      await waitForRuns();
      expect(countStarts()).toBe(1);
      const gatePath = join(gateDirectory, GATE_FILE);
      writeFileSync(gatePath, "");
      await Promise.all([first, second]);

      expect(countStarts()).toBe(2);
    });
  });
});

describe("PdfToolsAdapter.findTables()", () => {
  it("names the installation when python is missing", async () => {
    const adapter = new PdfToolsAdapter({ python: MISSING, workQueue: buildHeavyQueueFixture() });

    await expect(adapter.findTables(new Uint8Array([1]))).rejects.toThrow("is not installed");
  });
});
