export class BrowserUnavailableError extends Error {
  constructor() {
    super("The browser could not start. Install it with `npx patchright install chrome`, or set INVESTMENT_MCP_BROWSER to off.");
    this.name = "BrowserUnavailableError";
  }
}
