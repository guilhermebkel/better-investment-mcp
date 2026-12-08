import { describe, expect, it } from "vitest";
import { BrowserHttpAdapter } from "@/Adapters/Browser/BrowserHttpAdapter.ts";
import { FallbackHttpAdapter } from "@/Adapters/Browser/FallbackHttpAdapter.ts";
import { HttpFailureError } from "@/Errors/HttpFailureError.ts";
import type { BrowserLauncherPort } from "@/Protocols/BrowserProtocol.ts";
import type { HttpPort } from "@/Protocols/HttpProtocol.ts";
import { FakeBrowser } from "@/Testing/FakeBrowser.ts";

const LAUNCH = { channel: "chrome", isHeadless: false, profileDir: "/tmp/profile", args: [] };
const HOST = "a.example.test";
const URL_FOR_A = `https://${HOST}/fii/getcaixa`;
const PLAIN_TEXT = "plain";
const wait = (): Promise<void> => Promise.resolve();

const buildPrimary = (failure?: HttpFailureError): HttpPort => {
  const answer = <Value>(value: Value): Promise<Value> => (
    failure === undefined ? Promise.resolve(value) : Promise.reject(failure)
  );
  return {
    getText: () => answer(PLAIN_TEXT),
    getBytes: () => answer(new Uint8Array()),
    postForm: () => answer(PLAIN_TEXT),
    getCookies: () => Promise.resolve([]),
    downloadToFile: () => Promise.resolve(0),
  };
};

const buildFallback = (primary: HttpPort, browser: BrowserLauncherPort): FallbackHttpAdapter => {
  const adapter = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH, pause: wait }, browser);
  return new FallbackHttpAdapter(primary, adapter);
};

describe("FallbackHttpAdapter.getText()", () => {
  describe("when the plain HTTP call answers", () => {
    it("returns its answer and does not start the browser", async () => {
      const browser = FakeBrowser.build();
      const adapter = buildFallback(buildPrimary(), browser.launcher);

      await expect(adapter.getText(URL_FOR_A)).resolves.toBe(PLAIN_TEXT);
      expect(browser.launches).toHaveLength(0);
    });
  });

  describe("when the plain HTTP call gets a 403", () => {
    it("reads the page through the browser instead", async () => {
      const browser = FakeBrowser.build();
      const adapter = buildFallback(buildPrimary(new HttpFailureError("status 403", 403)), browser.launcher);

      await expect(adapter.getText(URL_FOR_A)).resolves.toBe("ok");
      expect(browser.launches).toHaveLength(1);
    });
  });

  describe("when the plain HTTP call gets another error status", () => {
    it("fails with that status and does not start the browser", async () => {
      const browser = FakeBrowser.build();
      const adapter = buildFallback(buildPrimary(new HttpFailureError("status 500", 500)), browser.launcher);

      await expect(adapter.getText(URL_FOR_A)).rejects.toMatchObject({ status: 500 });
      expect(browser.launches).toHaveLength(0);
    });
  });
});

describe("FallbackHttpAdapter.close()", () => {
  it("closes the browser session that a fallback opened", async () => {
    const browser = FakeBrowser.build();
    const adapter = buildFallback(buildPrimary(new HttpFailureError("status 403", 403)), browser.launcher);
    await adapter.getText(URL_FOR_A);

    await adapter.close();

    expect(browser.sessionCloses).toBe(1);
  });
});
