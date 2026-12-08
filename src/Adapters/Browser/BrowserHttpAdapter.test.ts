import { describe, expect, it, vi } from "vitest";
import { BrowserUnavailableError } from "@/Errors/BrowserUnavailableError.ts";
import { HttpFailureError } from "@/Errors/HttpFailureError.ts";
import { HttpRefusedError } from "@/Errors/HttpRefusedError.ts";
import { BrowserHttpAdapter } from "@/Adapters/Browser/BrowserHttpAdapter.ts";
import type { BrowserFetchAnswer, BrowserFetchRequest } from "@/Protocols/BrowserProtocol.ts";
import { FakeBrowser } from "@/Testing/FakeBrowser.ts";

const LAUNCH = { channel: "chrome", isHeadless: false, profileDir: "/tmp/profile", args: [] };
const HOST = "a.example.test";
const OTHER_HOST = "b.example.test";
const SITE = `https://${HOST}`;
const OTHER_SITE = `https://${OTHER_HOST}`;
const wait = (): Promise<void> => Promise.resolve();
const HELLO_BASE64 = "aGVsbG8=";
const OK_BASE64 = "b2s=";
const SMALL_LIMIT_BYTES = 4;
const SHORT_CHALLENGE_MS = 3000;
const CHALLENGE_POLL_MS = 1000;
const CHALLENGE_TITLE = "Just a moment...";
const BLOCK_TITLE = "Attention Required! | Cloudflare";
const SECRET_PROFILE = "/home/user/PROFILE-FAKE-SECRET";
const PATHS_FOR_A = `${SITE}/fii/getcaixa`;

const answerWith = (answer: Partial<BrowserFetchAnswer>) => (): Promise<BrowserFetchAnswer> => Promise.resolve({
  status: 200,
  isRedirect: false,
  bodyBase64: OK_BASE64,
  ...answer,
});

describe("BrowserHttpAdapter.getText()", () => {
  describe("when the challenge passes", () => {
    it("returns the body of the same-origin fetch made from the page", async () => {
      const browser = FakeBrowser.build({ titles: [CHALLENGE_TITLE, CHALLENGE_TITLE, "StatusInvest"] });
      const adapter = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH, pause: wait }, browser.launcher);

      const text = await adapter.getText(PATHS_FOR_A);

      expect(text).toBe("ok");
      expect(browser.pages[0]?.titleReads).toBe(3);
      expect(browser.pages[0]?.requests).toStrictEqual([{ url: PATHS_FOR_A, method: "GET" }]);
    });

    it("waits one poll per challenge title read before the page is used", async () => {
      const pauses: number[] = [];
      const recordPause = (ms: number): Promise<void> => {
        pauses.push(ms);
        return Promise.resolve();
      };
      const browser = FakeBrowser.build({ titles: [CHALLENGE_TITLE, CHALLENGE_TITLE, "StatusInvest"] });
      const adapter = new BrowserHttpAdapter(
        { allowedHosts: [HOST], launch: LAUNCH, pause: recordPause },
        browser.launcher,
      );

      await adapter.getBytes(PATHS_FOR_A);

      expect(pauses).toStrictEqual([CHALLENGE_POLL_MS, CHALLENGE_POLL_MS]);
    });
  });

  describe("when the challenge does not pass", () => {
    it("fails with a 403 that names the host, and writes nothing", async () => {
      const browser = FakeBrowser.build({ titles: [CHALLENGE_TITLE] });
      const adapter = new BrowserHttpAdapter(
        { allowedHosts: [HOST], challengeTimeoutMs: SHORT_CHALLENGE_MS, launch: LAUNCH, pause: wait },
        browser.launcher,
      );

      const failure = adapter.getText(PATHS_FOR_A);

      await expect(failure).rejects.toBeInstanceOf(HttpFailureError);
      await expect(failure).rejects.toMatchObject({ status: 403 });
      await expect(failure).rejects.toThrow(
        "The vendor did not answer: a.example.test did not pass its browser challenge; the site blocks this browser",
      );
      expect(browser.pages[0]?.requests).toStrictEqual([]);
      expect(browser.pages[0]?.closes).toBe(1);
    });
  });

  describe("when the site shows a block page", () => {
    it("fails at once with a 403, without waiting for the challenge timeout", async () => {
      const pauses: number[] = [];
      const recordPause = (ms: number): Promise<void> => {
        pauses.push(ms);
        return Promise.resolve();
      };
      const browser = FakeBrowser.build({ titles: [BLOCK_TITLE] });
      const adapter = new BrowserHttpAdapter(
        { allowedHosts: [HOST], launch: LAUNCH, pause: recordPause },
        browser.launcher,
      );

      const failure = adapter.getText(PATHS_FOR_A);

      await expect(failure).rejects.toBeInstanceOf(HttpFailureError);
      await expect(failure).rejects.toMatchObject({ status: 403 });
      await expect(failure).rejects.toThrow("a.example.test returned a block page; the site blocks this browser");
      expect(pauses).toStrictEqual([]);
      expect(browser.pages[0]?.titleReads).toBe(1);
      expect(browser.pages[0]?.requests).toStrictEqual([]);
    });

    it("fails at once when the page body carries the block marker, even under a neutral title", async () => {
      const pauses: number[] = [];
      const recordPause = (ms: number): Promise<void> => {
        pauses.push(ms);
        return Promise.resolve();
      };
      const browser = FakeBrowser.build({ titles: ["StatusInvest"], isBlocked: true });
      const adapter = new BrowserHttpAdapter(
        { allowedHosts: [HOST], launch: LAUNCH, pause: recordPause },
        browser.launcher,
      );

      await expect(adapter.getText(PATHS_FOR_A)).rejects.toMatchObject({ status: 403 });
      expect(pauses).toStrictEqual([]);
      expect(browser.pages[0]?.requests).toStrictEqual([]);
    });
  });

  describe("when the page only says it is checking the browser", () => {
    it("keeps waiting through the waiting title, and reads the block markers only once it has passed", async () => {
      const browser = FakeBrowser.build({ titles: [CHALLENGE_TITLE, CHALLENGE_TITLE, "StatusInvest"], isBlocked: true });
      const adapter = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH, pause: wait }, browser.launcher);

      await expect(adapter.getText(PATHS_FOR_A)).rejects.toMatchObject({ status: 403 });
      expect(browser.pages[0]?.titleReads).toBe(3);
    });
  });

  describe("when the host is not in the allowed list", () => {
    it("refuses the address before any browser starts", async () => {
      const browser = FakeBrowser.build();
      const adapter = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH, pause: wait }, browser.launcher);

      await expect(adapter.getText("https://other.test/x")).rejects.toThrow(
        "The HTTP request was refused: other.test is not in the host list of this adapter",
      );
      expect(browser.launches).toStrictEqual([]);
    });
  });

  describe("when the address is not https", () => {
    it("refuses it before any browser starts", async () => {
      const browser = FakeBrowser.build();
      const adapter = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH, pause: wait }, browser.launcher);

      await expect(adapter.getText(`http://${HOST}/x`)).rejects.toThrow(
        "The HTTP request was refused: only https addresses are read through the browser",
      );
      expect(browser.launches).toStrictEqual([]);
    });
  });

  describe("when the response is larger than the limit", () => {
    it.each([
      { name: "the declared length", answer: { bodyBase64: HELLO_BASE64, declaredBytes: 5 } },
      { name: "the body", answer: { bodyBase64: HELLO_BASE64 } },
    ])("refuses $name over the limit", async ({ answer }) => {
      const browser = FakeBrowser.build({ answer: answerWith(answer) });
      const adapter = new BrowserHttpAdapter(
        { allowedHosts: [HOST], maxBytes: SMALL_LIMIT_BYTES, launch: LAUNCH, pause: wait },
        browser.launcher,
      );

      await expect(adapter.getBytes(PATHS_FOR_A)).rejects.toThrow(
        "The HTTP request was refused: the response is larger than 4 bytes",
      );
    });
  });

  describe("when the vendor redirects", () => {
    it("refuses the redirect and does not follow it", async () => {
      const browser = FakeBrowser.build({ answer: answerWith({ status: 0, isRedirect: true }) });
      const adapter = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH, pause: wait }, browser.launcher);

      await expect(adapter.getBytes(PATHS_FOR_A)).rejects.toThrow(
        "The HTTP request was refused: the vendor redirected the request, and redirects are not followed",
      );
    });
  });

  describe("when the vendor answers with an error status", () => {
    it("fails with the status, so the StatusInvest adapter can apply its policy", async () => {
      const browser = FakeBrowser.build({ answer: answerWith({ status: 404 }) });
      const adapter = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH, pause: wait }, browser.launcher);

      const failure = adapter.getBytes(PATHS_FOR_A);

      await expect(failure).rejects.toMatchObject({ status: 404 });
    });
  });

  describe("when the answer does not come in time", () => {
    it("fails when the timeout is over", async () => {
      const browser = FakeBrowser.build({ answer: () => new Promise<BrowserFetchAnswer>(() => undefined) });
      const adapter = new BrowserHttpAdapter(
        { allowedHosts: [HOST], timeoutMs: 10, launch: LAUNCH, pause: wait },
        browser.launcher,
      );

      await expect(adapter.getBytes(PATHS_FOR_A)).rejects.toThrow(
        "The vendor did not answer: the request failed: no answer within 10 ms",
      );
    });
  });

  describe("when two sites are read", () => {
    it("opens one page per origin and sends each request to its own page", async () => {
      const browser = FakeBrowser.build();
      const adapter = new BrowserHttpAdapter(
        { allowedHosts: [HOST, OTHER_HOST], launch: LAUNCH, pause: wait },
        browser.launcher,
      );

      await adapter.getText(`${SITE}/first`);
      await adapter.getText(`${OTHER_SITE}/second`);
      await adapter.getText(`${SITE}/third`);

      expect(browser.launches).toStrictEqual([LAUNCH]);
      expect(browser.pages.map((page) => page.visits)).toStrictEqual([[`${SITE}/`], [`${OTHER_SITE}/`]]);
      expect(browser.pages.map((page) => page.requests.map((request) => request.url))).toStrictEqual([
        [`${SITE}/first`, `${SITE}/third`],
        [`${OTHER_SITE}/second`],
      ]);
    });
  });

  describe("when two calls come at the same time", () => {
    it("runs the second call only after the first one ends", async () => {
      const gate: { release?: () => void } = {};
      const gatePromise = new Promise<void>((resolve) => {
        gate.release = resolve;
      });
      const events: string[] = [];
      const browser = FakeBrowser.build({
        answer: async (request: BrowserFetchRequest) => {
          events.push(`start ${request.url}`);
          if (request.url.endsWith("/first")) {
            await gatePromise;
          }
          events.push(`end ${request.url}`);
          return { status: 200, isRedirect: false, bodyBase64: OK_BASE64 };
        },
      });
      const adapter = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH, pause: wait }, browser.launcher);

      const first = adapter.getBytes(`${SITE}/first`);
      const second = adapter.getBytes(`${SITE}/second`);
      await vi.waitFor(() => {
        expect(events).toStrictEqual([`start ${SITE}/first`]);
      });
      await new Promise((resolve) => setImmediate(resolve));
      gate.release?.();
      await Promise.all([first, second]);

      expect(events).toStrictEqual([
        `start ${SITE}/first`,
        `end ${SITE}/first`,
        `start ${SITE}/second`,
        `end ${SITE}/second`,
      ]);
    });
  });

  describe("when the browser cannot start", () => {
    it("names the install command and never the profile path", async () => {
      const adapter = new BrowserHttpAdapter(
        { allowedHosts: [HOST], launch: { ...LAUNCH, profileDir: SECRET_PROFILE }, pause: wait },
        () => Promise.reject(new Error(`cannot open ${SECRET_PROFILE}`)),
      );

      const failure = adapter.getBytes(PATHS_FOR_A).catch((error: unknown) => error);

      await expect(failure).resolves.toStrictEqual(new BrowserUnavailableError());
    });
  });
});

describe("BrowserHttpAdapter.close()", () => {
  describe("when the adapter is closed", () => {
    it("closes the pages and the browser session", async () => {
      const browser = FakeBrowser.build();
      const adapter = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH, pause: wait }, browser.launcher);
      await adapter.getBytes(PATHS_FOR_A);

      await adapter.close();

      expect(browser.pages[0]?.closes).toBe(1);
      expect(browser.sessionCloses).toBe(1);
    });
  });
});

describe("BrowserHttpAdapter.postForm()", () => {
  describe("when a form is posted", () => {
    it("sends the form as a multipart body from the page", async () => {
      const browser = FakeBrowser.build();
      const adapter = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH, pause: wait }, browser.launcher);

      const text = await adapter.postForm(`${SITE}/acao/indicatorhistorical`, { ticker: "PETR4" });

      const [request] = browser.pages[0]?.requests ?? [];
      expect(text).toBe("ok");
      expect(request?.method).toBe("POST");
      expect(request?.contentType?.startsWith("multipart/form-data; boundary=")).toBe(true);
      expect(request?.body).toContain("PETR4");
    });
  });

  describe("when the caller sends its own headers", () => {
    it("refuses them, since the page sends its own", async () => {
      const browser = FakeBrowser.build();
      const adapter = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH, pause: wait }, browser.launcher);

      const failure = adapter.getText(PATHS_FOR_A, "utf-8", { accept: "text/html" });

      await expect(failure).rejects.toThrow(
        "The HTTP request was refused: request headers are not supported by BrowserHttpAdapter",
      );
    });
  });
});

describe("BrowserHttpAdapter.getCookies()", () => {
  describe("when cookies or a file download are asked", () => {
    it("refuses both as not supported", async () => {
      const adapter = new BrowserHttpAdapter({ allowedHosts: [HOST], launch: LAUNCH }, FakeBrowser.build().launcher);

      await expect(adapter.getCookies()).rejects.toBeInstanceOf(HttpRefusedError);
      await expect(adapter.downloadToFile()).rejects.toThrow(
        "The HTTP request was refused: not supported by BrowserHttpAdapter",
      );
    });
  });
});

describe("BrowserHttpAdapter.buildLaunchOptions()", () => {
  describe("when no executable path is given", () => {
    it("launches the channel, with the arguments and no viewport", () => {
      const options = BrowserHttpAdapter.buildLaunchOptions({ ...LAUNCH, args: ["--no-sandbox"] });

      expect(options).toStrictEqual({
        channel: "chrome",
        headless: false,
        viewport: null,
        args: ["--no-sandbox"],
      });
    });
  });

  describe("when an executable path is given", () => {
    it("launches that executable instead of the channel", () => {
      const options = BrowserHttpAdapter.buildLaunchOptions({ ...LAUNCH, executablePath: "/usr/bin/chromium", args: [] });

      expect(options).toStrictEqual({
        executablePath: "/usr/bin/chromium",
        headless: false,
        viewport: null,
        args: [],
      });
    });
  });
});
