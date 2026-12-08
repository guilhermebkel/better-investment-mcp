import { HttpAdapter } from "@/Adapters/Http/HttpAdapter.ts";
import { HttpRefusedError } from "@/Errors/HttpRefusedError.ts";
import type { FieldNameToValue, HeaderNameToValue, HttpOptions, HttpPort } from "@/Protocols/HttpProtocol.ts";

export class ScopedBrowserHttpAdapter implements HttpPort {
  private readonly browser: HttpPort;
  private readonly allowedHosts: readonly string[];
  private readonly maxBytes: number;

  constructor(browser: HttpPort, options: Pick<HttpOptions, "allowedHosts" | "maxBytes">) {
    // Why: the browser is shared by the sources with a fallback, so each source's own host list and size limit are checked here.
    this.browser = browser;
    this.allowedHosts = options.allowedHosts;
    this.maxBytes = options.maxBytes ?? HttpAdapter.DEFAULT_MAX_BYTES;
  }

  async getText(url: string, encoding?: string, requestHeaders?: HeaderNameToValue): Promise<string> {
    this.checkHost(url);
    const text = await this.browser.getText(url, encoding, requestHeaders);
    this.checkSize(new TextEncoder().encode(text).byteLength);
    return text;
  }

  async getBytes(url: string): Promise<Uint8Array> {
    this.checkHost(url);
    const bytes = await this.browser.getBytes(url);
    this.checkSize(bytes.byteLength);
    return bytes;
  }

  async postForm(url: string, fieldToValue: FieldNameToValue): Promise<string> {
    this.checkHost(url);
    const text = await this.browser.postForm(url, fieldToValue);
    this.checkSize(new TextEncoder().encode(text).byteLength);
    return text;
  }

  getCookies(): Promise<string[]> {
    // Why: the browser does not return cookies or files, so these are refused before the browser is asked.
    return Promise.reject(new HttpRefusedError("cookies are not read through the browser"));
  }

  downloadToFile(url: string, filePath: string): Promise<number> {
    void url;
    void filePath;
    return Promise.reject(new HttpRefusedError("file downloads are not read through the browser"));
  }

  private checkHost(url: string): void {
    const host = new URL(url).hostname;
    if (!this.allowedHosts.includes(host)) {
      throw new HttpRefusedError("the host is not in the adapter's list");
    }
  }

  private checkSize(byteCount: number): void {
    if (byteCount > this.maxBytes) {
      throw new HttpRefusedError("the response is larger than the limit");
    }
  }
}
