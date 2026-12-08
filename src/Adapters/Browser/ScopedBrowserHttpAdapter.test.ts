import { describe, expect, it } from "vitest";
import { ScopedBrowserHttpAdapter } from "@/Adapters/Browser/ScopedBrowserHttpAdapter.ts";
import { HttpRefusedError } from "@/Errors/HttpRefusedError.ts";
import { FakeBrowser } from "@/Testing/FakeBrowser.ts";
import { BrowserHttpAdapter } from "@/Adapters/Browser/BrowserHttpAdapter.ts";

const LAUNCH = { channel: "chrome", isHeadless: false, profileDir: "/tmp/profile", args: [] };
const HOST = "a.example.test";
const OTHER_HOST = "b.example.test";
const URL_FOR_A = `https://${HOST}/fii/getcaixa`;
const URL_FOR_OTHER = `https://${OTHER_HOST}/fii/getcaixa`;
const ELEVEN_BYTES_BASE64 = "aGVsbG8gd29ybGQ=";
const SMALL_LIMIT_BYTES = 4;

const buildScoped = (browser: BrowserHttpAdapter, maxBytes?: number): ScopedBrowserHttpAdapter =>
  new ScopedBrowserHttpAdapter(browser, { allowedHosts: [HOST], maxBytes });

describe("ScopedBrowserHttpAdapter.getText()", () => {
  describe("when the host is in the source's list", () => {
    it("reads through the shared browser", async () => {
      const run = FakeBrowser.build();
      const browser = new BrowserHttpAdapter({ allowedHosts: [HOST, OTHER_HOST], launch: LAUNCH }, run.launcher);

      await expect(buildScoped(browser).getText(URL_FOR_A)).resolves.toBe("ok");
      expect(run.launches).toHaveLength(1);
    });
  });

  describe("when the host is not in the source's list", () => {
    it("refuses it without starting the browser, even if the shared browser allows the host", async () => {
      const run = FakeBrowser.build();
      const browser = new BrowserHttpAdapter({ allowedHosts: [HOST, OTHER_HOST], launch: LAUNCH }, run.launcher);

      await expect(buildScoped(browser).getText(URL_FOR_OTHER)).rejects.toBeInstanceOf(HttpRefusedError);
      expect(run.launches).toHaveLength(0);
    });
  });

  describe("when the answer is larger than the source's limit", () => {
    it("refuses it", async () => {
      const answer = { status: 200, isRedirect: false, bodyBase64: ELEVEN_BYTES_BASE64 };
      const run = FakeBrowser.build({ answer: () => Promise.resolve(answer) });
      const browser = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH }, run.launcher);

      const scoped = buildScoped(browser, SMALL_LIMIT_BYTES);

      await expect(scoped.getBytes(URL_FOR_A)).rejects.toBeInstanceOf(HttpRefusedError);
    });
  });
});

describe("ScopedBrowserHttpAdapter.downloadToFile()", () => {
  it("refuses file downloads, which the browser does not do", async () => {
    const browser = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH }, FakeBrowser.build().launcher);

    await expect(buildScoped(browser).downloadToFile(URL_FOR_A, "/tmp/file")).rejects.toBeInstanceOf(HttpRefusedError);
  });
});
