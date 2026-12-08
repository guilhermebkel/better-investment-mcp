import type { BrowserContext, Page } from "patchright";
import { BrowserUnavailableError } from "@/Errors/BrowserUnavailableError.ts";
import { HttpFailureError } from "@/Errors/HttpFailureError.ts";
import { HttpRefusedError } from "@/Errors/HttpRefusedError.ts";
import { HttpAdapter } from "@/Adapters/Http/HttpAdapter.ts";
import { LogUtil } from "@/Utils/LogUtil.ts";
import type {
  BrowserFetchAnswer,
  BrowserFetchRequest,
  BrowserFormBody,
  BrowserHttpOptions,
  BrowserLaunchOptions,
  BrowserLauncherPort,
  BrowserPagePort,
  BrowserRequestInit,
  BrowserSessionPort,
  ChallengeTitle,
  PageDocument,
} from "@/Protocols/BrowserProtocol.ts";
import type { FieldNameToValue, HeaderNameToValue, HttpPort } from "@/Protocols/HttpProtocol.ts";

const FORBIDDEN_STATUS = 403;
const SUCCESS_MAX = 299;
const CHALLENGE_POLL_MS = 1000;
const CHALLENGE_TIMEOUT_MS = 30_000;
const HTTPS_PROTOCOL = "https:";
const BASE64 = "base64";

const fetchInPage = async (request: BrowserFetchRequest): Promise<BrowserFetchAnswer> => {
  // Why: this function runs inside the page, so it uses only its argument and the page's own fetch.
  const headerNameToValue: Record<string, string> = {};
  if (request.contentType !== undefined) {
    headerNameToValue["content-type"] = request.contentType;
  }
  const response = await fetch(request.url, {
    headers: headerNameToValue,
    method: request.method,
    body: request.body,
    credentials: "same-origin",
    redirect: "manual",
  });
  if (response.type === "opaqueredirect") {
    return { status: response.status, isRedirect: true, bodyBase64: "" };
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const chunkSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  const declared = response.headers.get("content-length");
  const declaredBytes = declared === null ? undefined : Number(declared);
  return { status: response.status, isRedirect: false, bodyBase64: btoa(binary), declaredBytes };
};

const readBlockMarkers = (): boolean => {
  // Why: runs inside the page; the tsconfig has no DOM library, so the document is typed by PageDocument.
  // Cloudflare's block page carries a cf-error element or the "Sorry, you have been blocked" text.
  const pageDocument = (globalThis as unknown as { document: PageDocument }).document;
  const text = pageDocument.body?.innerText ?? "";
  return pageDocument.querySelector("[id*=cf-error], [class*=cf-error]") !== null
    || text.includes("Sorry, you have been blocked");
};

export class BrowserHttpAdapter implements HttpPort {
  static readonly WAITING_TITLE: ChallengeTitle = "Just a moment";
  static readonly BLOCKED_TITLE: ChallengeTitle = "Attention Required";
  static readonly DEFAULT_CHALLENGE_TIMEOUT_MS = CHALLENGE_TIMEOUT_MS;

  static async start(options: BrowserLaunchOptions): Promise<BrowserSessionPort> {
    const { chromium } = await import("patchright");
    const context: BrowserContext = await chromium.launchPersistentContext(
      options.profileDir,
      BrowserHttpAdapter.buildLaunchOptions(options),
    );
    return {
      openPage: async () => BrowserHttpAdapter.wrapPage(await context.newPage()),
      close: () => context.close(),
    };
  }

  static buildLaunchOptions(options: BrowserLaunchOptions) {
    // Why: an executable path replaces the channel, so the channel is sent only when no path is given.
    const target = options.executablePath === undefined
      ? { channel: options.channel }
      : { executablePath: options.executablePath };
    return {
      ...target,
      headless: options.isHeadless,
      viewport: null,
      args: [...options.args],
    };
  }

  private static wrapPage(page: Page): BrowserPagePort {
    return {
      goto: async (url, timeoutMs) => {
        await page.goto(url, {
          timeout: timeoutMs,
          waitUntil: "domcontentloaded",
        });
      },
      title: () => page.title(),
      isBlocked: () => page.evaluate(readBlockMarkers),
      fetch: (request) => page.evaluate(fetchInPage, request),
      close: () => page.close(),
    };
  }

  private static async encodeForm(form: FormData): Promise<BrowserFormBody> {
    // Why: a Response writes the form as the multipart body the server expects, with its boundary.
    const response = new Response(form);
    const contentType = response.headers.get("content-type") ?? "";
    const body = await response.text();
    return { contentType, body };
  }

  private readonly allowedHosts: ReadonlySet<string>;
  private readonly maxBytes: number;
  private readonly timeoutMs: number;
  private readonly challengeTimeoutMs: number;
  private readonly launchOptions: BrowserLaunchOptions;
  private readonly launcher: BrowserLauncherPort;
  private readonly pause: (ms: number) => Promise<void>;
  private readonly originToPage = new Map<string, BrowserPagePort>();
  private session: Promise<BrowserSessionPort> | undefined;
  // Why: once the browser failed to start, the process does not try again; every read then gets the unavailable error at once.
  private isUnavailable = false;
  private turn: Promise<void> = Promise.resolve();

  constructor(
    options: BrowserHttpOptions,
    launcher: BrowserLauncherPort = (launchOptions) => BrowserHttpAdapter.start(launchOptions),
  ) {
    this.allowedHosts = new Set(options.allowedHosts);
    this.maxBytes = options.maxBytes ?? HttpAdapter.DEFAULT_MAX_BYTES;
    this.timeoutMs = options.timeoutMs ?? HttpAdapter.DEFAULT_TIMEOUT_MS;
    this.challengeTimeoutMs = options.challengeTimeoutMs ?? BrowserHttpAdapter.DEFAULT_CHALLENGE_TIMEOUT_MS;
    this.launchOptions = options.launch;
    this.launcher = launcher;
    this.pause = options.pause ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async getText(url: string, encoding = "utf-8", requestHeaders: HeaderNameToValue = {}): Promise<string> {
    BrowserHttpAdapter.checkHeaders(requestHeaders);
    const bytes = await this.request(url, { method: "GET" });
    return new TextDecoder(encoding).decode(bytes);
  }

  async getBytes(url: string): Promise<Uint8Array> {
    return this.request(url, { method: "GET" });
  }

  async postForm(url: string, fieldToValue: FieldNameToValue): Promise<string> {
    const form = new FormData();
    for (const [name, value] of Object.entries(fieldToValue)) {
      form.append(name, value);
    }
    const bytes = await this.request(url, { method: "POST", form });
    return new TextDecoder("utf-8").decode(bytes);
  }

  getCookies(): Promise<string[]> {
    return Promise.reject(new HttpRefusedError("not supported by BrowserHttpAdapter"));
  }

  downloadToFile(): Promise<number> {
    return Promise.reject(new HttpRefusedError("not supported by BrowserHttpAdapter"));
  }

  async close(): Promise<void> {
    await this.runInTurn(async () => {
      const pages = [...this.originToPage.values()];
      this.originToPage.clear();
      await Promise.all(pages.map((page) => page.close().catch(() => undefined)));
      const session = this.session;
      this.session = undefined;
      if (session !== undefined) {
        await (await session).close();
      }
    });
  }

  private static checkHeaders(requestHeaders: HeaderNameToValue): void {
    if (Object.keys(requestHeaders).length > 0) {
      throw new HttpRefusedError("request headers are not supported by BrowserHttpAdapter");
    }
  }

  private async request(url: string, init: BrowserRequestInit): Promise<Uint8Array> {
    const target = this.checkTarget(url);
    return this.runInTurn(() => this.requestOnPage(target, init));
  }

  private async requestOnPage(target: URL, init: BrowserRequestInit): Promise<Uint8Array> {
    const page = await this.readOriginPage(target);
    const encoded = init.form === undefined ? {} : await BrowserHttpAdapter.encodeForm(init.form);
    const request: BrowserFetchRequest = { url: target.href, method: init.method, ...encoded };
    const answer = await this.readWithinTimeout(page.fetch(request));
    return this.readAnswer(answer);
  }

  private checkTarget(url: string): URL {
    const target = new URL(url);
    if (target.protocol !== HTTPS_PROTOCOL) {
      throw new HttpRefusedError("only https addresses are read through the browser");
    }
    if (!this.allowedHosts.has(target.hostname)) {
      throw new HttpRefusedError(`${target.hostname} is not in the host list of this adapter`);
    }
    return target;
  }

  private async readOriginPage(target: URL): Promise<BrowserPagePort> {
    const cached = this.originToPage.get(target.origin);
    if (cached !== undefined) {
      return cached;
    }
    const session = await this.readSession();
    const page = await session.openPage();
    try {
      await page.goto(`${target.origin}/`, this.challengeTimeoutMs);
      await this.waitForChallenge(page, target.hostname);
    } catch (error) {
      await page.close().catch(() => undefined);
      throw error;
    }
    this.originToPage.set(target.origin, page);
    return page;
  }

  private async waitForChallenge(page: BrowserPagePort, host: string): Promise<void> {
    const maxPolls = this.challengeTimeoutMs / CHALLENGE_POLL_MS;
    for (let poll = 0; poll < maxPolls; poll++) {
      const title = await page.title();
      // Why: "Just a moment" is a challenge that clears by waiting; a block page does not, so it fails at once.
      if (title.includes(BrowserHttpAdapter.WAITING_TITLE)) {
        await this.pause(CHALLENGE_POLL_MS);
        continue;
      }
      if (title.includes(BrowserHttpAdapter.BLOCKED_TITLE) || (await page.isBlocked())) {
        throw BrowserHttpAdapter.buildBlockPageError(host, "returned a block page");
      }
      return;
    }
    throw BrowserHttpAdapter.buildBlockPageError(host, "did not pass its browser challenge");
  }

  private static buildBlockPageError(host: string, reason: string): HttpFailureError {
    // Why: a site's block is reported as 403, so the StatusInvest 403 policy applies; no page text is logged.
    return new HttpFailureError(`${host} ${reason}; the site blocks this browser`, FORBIDDEN_STATUS);
  }

  private async readSession(): Promise<BrowserSessionPort> {
    if (this.isUnavailable) {
      throw new BrowserUnavailableError();
    }
    if (this.session === undefined) {
      // Why: the event is logged once per process, because a failed start is not retried (see isUnavailable).
      LogUtil.logInfo("browser_launch");
      const starting = this.launcher(this.launchOptions).catch((): never => {
        this.session = undefined;
        this.isUnavailable = true;
        LogUtil.logWarn("browser_unavailable", { reason: "launch_failed" });
        throw new BrowserUnavailableError();
      });
      this.session = starting;
    }
    return this.session;
  }

  private readAnswer(answer: BrowserFetchAnswer): Uint8Array {
    if (answer.isRedirect) {
      throw new HttpRefusedError("the vendor redirected the request, and redirects are not followed");
    }
    if (answer.status > SUCCESS_MAX) {
      throw new HttpFailureError(`the vendor answered with status ${answer.status}`, answer.status);
    }
    if (answer.declaredBytes !== undefined && answer.declaredBytes > this.maxBytes) {
      throw new HttpRefusedError(HttpAdapter.buildOverLimitMessage(this.maxBytes));
    }
    const bytes = Buffer.from(answer.bodyBase64, BASE64);
    if (bytes.byteLength > this.maxBytes) {
      throw new HttpRefusedError(HttpAdapter.buildOverLimitMessage(this.maxBytes));
    }
    return bytes;
  }

  private async readWithinTimeout<Value>(work: Promise<Value>): Promise<Value> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_resolve, reject) => {
      const failure = new HttpFailureError(`the request failed: no answer within ${this.timeoutMs} ms`);
      timer = setTimeout(() => {
        reject(failure);
      }, this.timeoutMs);
    });
    try {
      return await Promise.race([work, expired]);
    } finally {
      clearTimeout(timer);
    }
  }

  private runInTurn<Value>(task: () => Promise<Value>): Promise<Value> {
    // Why: one call at a time, so two loads never drive the same page at once.
    const run = this.turn.then(task);
    this.turn = run.then(() => undefined, () => undefined);
    return run;
  }
}
