import { describe, expect, it, vi } from "vitest";
import { BrowserHttpAdapter } from "@/Adapters/Browser/BrowserHttpAdapter.ts";
import { FallbackHttpAdapter } from "@/Adapters/Browser/FallbackHttpAdapter.ts";
import { HttpFailureError } from "@/Errors/HttpFailureError.ts";
import type { BrowserLauncherPort } from "@/Protocols/BrowserProtocol.ts";
import type { HttpPort } from "@/Protocols/HttpProtocol.ts";
import { FakeBrowser } from "@/Testing/FakeBrowser.ts";

// Why: the mock counts when the patchright module is loaded, so a test can show that no browser import happens without a 403.
const patchrightLoads = vi.hoisted(() => vi.fn());
vi.mock("patchright", () => {
  patchrightLoads();
  return { chromium: { launchPersistentContext: () => Promise.reject(new Error("no browser in tests")) } };
});

const LAUNCH = { channel: "chrome", isHeadless: false, profileDir: "/tmp/profile", args: [] };
const HOST = "a.example.test";
const FORBIDDEN_DETAILS = "status 403";
const URL_FOR_A = `https://${HOST}/fii/getcaixa`;
const PLAIN_TEXT = "plain";
const wait = (): Promise<void> => Promise.resolve();
const buildFailingLauncher = (): Promise<never> => Promise.reject(new Error("no chrome at /home/user/PROFILE-FAKE-SECRET"));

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
      const adapter = buildFallback(buildPrimary(new HttpFailureError(FORBIDDEN_DETAILS, 403)), browser.launcher);

      await expect(adapter.getText(URL_FOR_A)).resolves.toBe("ok");
      expect(browser.launches).toHaveLength(1);
    });

    it("keeps a 403 that the browser itself answers, as it is", async () => {
      const forbiddenAnswer = { status: 403, isRedirect: false, bodyBase64: "" };
      const browser = FakeBrowser.build({ answer: () => Promise.resolve(forbiddenAnswer) });
      const adapter = buildFallback(buildPrimary(new HttpFailureError(FORBIDDEN_DETAILS, 403)), browser.launcher);

      await expect(adapter.getText(URL_FOR_A)).rejects.toMatchObject({ status: 403 });
      await expect(adapter.getText(URL_FOR_A)).rejects.not.toThrow("npx patchright install chrome");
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

  describe("when the browser is unavailable", () => {
    it("returns the vendor's 403 with the install hint, and names no profile path", async () => {
      const adapter = buildFallback(buildPrimary(new HttpFailureError(FORBIDDEN_DETAILS, 403)), buildFailingLauncher);

      const failure = adapter.getText(URL_FOR_A);

      await expect(failure).rejects.toBeInstanceOf(HttpFailureError);
      await expect(failure).rejects.toMatchObject({ status: 403 });
      await expect(failure).rejects.toThrow("npx patchright install chrome");
      await expect(failure).rejects.not.toThrow("PROFILE-FAKE-SECRET");
    });

    it("tries to start the browser once per process, and answers later 403s at once", async () => {
      const launcher = vi.fn(buildFailingLauncher);
      const adapter = buildFallback(buildPrimary(new HttpFailureError(FORBIDDEN_DETAILS, 403)), launcher);

      await expect(adapter.getText(URL_FOR_A)).rejects.toMatchObject({ status: 403 });
      await expect(adapter.getText(URL_FOR_A)).rejects.toMatchObject({ status: 403 });

      expect(launcher).toHaveBeenCalledTimes(1);
    });
  });

  describe("when no 403 is answered", () => {
    it("does not load the patchright module, so no browser import happens", async () => {
      patchrightLoads.mockClear();
      const browser = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH });
      const adapter = new FallbackHttpAdapter(buildPrimary(), browser);

      await adapter.getText(URL_FOR_A);

      expect(patchrightLoads).not.toHaveBeenCalled();
    });

    it("loads the patchright module only when a 403 asks the browser", async () => {
      patchrightLoads.mockClear();
      const browser = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH, pause: wait });
      const adapter = new FallbackHttpAdapter(buildPrimary(new HttpFailureError(FORBIDDEN_DETAILS, 403)), browser);

      await expect(adapter.getText(URL_FOR_A)).rejects.toMatchObject({ status: 403 });

      expect(patchrightLoads).toHaveBeenCalledTimes(1);
    });
  });
});

describe("FallbackHttpAdapter.close()", () => {
  it("closes the browser session that a fallback opened", async () => {
    const browser = FakeBrowser.build();
    const adapter = buildFallback(buildPrimary(new HttpFailureError(FORBIDDEN_DETAILS, 403)), browser.launcher);
    await adapter.getText(URL_FOR_A);

    await adapter.close();

    expect(browser.sessionCloses).toBe(1);
  });
});
