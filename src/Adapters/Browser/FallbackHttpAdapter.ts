import type { BrowserHttpAdapter } from "@/Adapters/Browser/BrowserHttpAdapter.ts";
import { BrowserUnavailableError } from "@/Errors/BrowserUnavailableError.ts";
import { HttpFailureError } from "@/Errors/HttpFailureError.ts";
import type { FieldNameToValue, HeaderNameToValue, HttpPort } from "@/Protocols/HttpProtocol.ts";

const FORBIDDEN_STATUS = 403;
// Why: the caller keeps the vendor's 403; the hint says how to enable the fallback, and names no path or environment value.
const UNAVAILABLE_HINT = "the browser fallback is unavailable: install it with `npx patchright install chrome`, "
  + "or set INVESTMENT_MCP_BROWSER_EXECUTABLE_PATH; set INVESTMENT_MCP_BROWSER=off to silence this";

export class FallbackHttpAdapter implements HttpPort {
  private readonly primary: HttpPort;
  private readonly browser: BrowserHttpAdapter;

  constructor(primary: HttpPort, browser: BrowserHttpAdapter) {
    this.primary = primary;
    this.browser = browser;
  }

  getText(url: string, encoding?: string, requestHeaders?: HeaderNameToValue): Promise<string> {
    return this.callWithFallback(
      () => this.primary.getText(url, encoding, requestHeaders),
      () => this.browser.getText(url, encoding, requestHeaders),
    );
  }

  getBytes(url: string): Promise<Uint8Array> {
    return this.callWithFallback(() => this.primary.getBytes(url), () => this.browser.getBytes(url));
  }

  postForm(url: string, fieldToValue: FieldNameToValue): Promise<string> {
    return this.callWithFallback(
      () => this.primary.postForm(url, fieldToValue),
      () => this.browser.postForm(url, fieldToValue),
    );
  }

  getCookies(url: string): Promise<string[]> {
    // Why: the browser does not return cookies or files, so these two stay on the plain HTTP adapter.
    return this.primary.getCookies(url);
  }

  downloadToFile(url: string, filePath: string): Promise<number> {
    return this.primary.downloadToFile(url, filePath);
  }

  async close(): Promise<void> {
    await this.browser.close();
  }

  private async callWithFallback<Value>(
    primaryCall: () => Promise<Value>,
    browserCall: () => Promise<Value>,
  ): Promise<Value> {
    // Why: ADR 0048, mode auto. The plain HTTP call is tried first; only a 403 from the vendor moves the call to the browser.
    try {
      return await primaryCall();
    } catch (error) {
      if (error instanceof HttpFailureError && error.status === FORBIDDEN_STATUS) {
        return await this.readThroughBrowser(browserCall);
      }
      throw error;
    }
  }

  private async readThroughBrowser<Value>(browserCall: () => Promise<Value>): Promise<Value> {
    try {
      return await browserCall();
    } catch (error) {
      if (error instanceof BrowserUnavailableError) {
        throw new HttpFailureError(`the vendor answered with status ${FORBIDDEN_STATUS}; ${UNAVAILABLE_HINT}`, FORBIDDEN_STATUS);
      }
      throw error;
    }
  }
}
