# StatusInvest through an optional, per-origin browser adapter

Date: 2026-12-07.

Status: accepted; implemented with this decision. It amends ADR 0018 (StatusInvest part) and applies the amendment of ADR 0032 ("Amendment of 2026-12-07") for StatusInvest only.

StatusInvest answers plain HTTP requests from this server with a Cloudflare challenge (HTTP 403), so its fundamentals and FII monthly fallback data are blocked (ADR 0015, ADR 0018). The owner uses the server only on his own machine, for himself, and has decided to read that site through a browser on that machine.

## Decision

- A new adapter, `BrowserHttpAdapter` in `src/Adapters/Browser/`, implements `HttpPort` with the same contract as `HttpAdapter`: the host list, the size limit, the timeout, the refusal of redirects and the same errors.
- It reads a site through one page per origin (scheme and host of the requested address). The first call to an origin opens a page there, navigates once to the root of that origin, and waits while the page title still says a challenge ("Just a moment", "Attention Required"). The wait is polled once a second, up to 30 seconds. When it does not pass, the call fails with a 403 error that names the host, so the StatusInvest adapter applies its existing 403 policy.
- Each request is a `fetch` that runs inside that page, same-origin, so the cookies the challenge set are sent with it. The adapter never sends requests from Node: the Node TLS stack and IP are not what the site sees from the browser.
- Calls are serialized per adapter, one at a time. `close()` closes the pages and the browser session.
- Only `https` addresses in the adapter's host list are read. Caller headers and `getCookies` and `downloadToFile` are refused as not supported.
- The adapter is used for StatusInvest only, and only when `INVESTMENT_MCP_BROWSER=on`. The default is `off`: `VendorCatalogService.buildStatusInvestHttp()` then returns the `HttpAdapter` as before, and the published package behaves the same.
- Options, all read in `EnvUtil`: `INVESTMENT_MCP_BROWSER_CHANNEL` (default `chrome`), `INVESTMENT_MCP_BROWSER_HEADLESS` (default `false`, a visible window, as the patchright README recommends), and `INVESTMENT_MCP_BROWSER_PROFILE_DIR` (default: a folder named `investment-mcp-browser-profile` in `INVESTMENT_MCP_CACHE_DIR`, or in the system temporary directory). No environment value is logged or put in an error.
- The browser is `patchright` 1.64.3 (Apache-2.0, Node 20 or later), pinned exactly in `optionalDependencies`. Only `src/Adapters/Browser/BrowserHttpAdapter.ts` imports it, and only dynamically, when the browser is started. The bundle keeps it external (`tsup.config.ts`), `pnpm check:licenses` checks it as a runtime package, and the lint rule for vendor SDKs allows the import only in that folder.
- The browser binary is not an npm package. The owner installs it on the machine that runs the server with `npx patchright install chrome`. It is not in `pnpm ensure-deps` or in the Dockerfile.

## Consequences

- Exception to the dependency rule (`AGENTS.md`, "A dependency that is not an npm package ... is pinned in the setup and in the Dockerfile"): the Chrome binary that patchright drives is installed by the owner and is not pinned or checked by the harness. Its only effect is when `INVESTMENT_MCP_BROWSER=on`; the adapter fails with a message that names the install command when it is missing.
- The Docker image does not include the browser: its base is Alpine (musl), and the image runs `better-investment-mcp` without a display. The `patchright` package is installed in the image as an optional dependency (its JavaScript only); with the browser off it is never loaded.
- The browser profile folder holds the cookies of the sites it visits. It is written only with the browser on, it is kept outside the repository, and it is the only new place the server writes (`AGENTS.md`, rules on writes).
- The rule "the server never bypasses a block" (ADR 0018, ADR 0025) is amended for StatusInvest only, as ADR 0032 describes. Every other source keeps it.
- Captcha pages are not solved. A page that asks for a captcha does not pass the title check and fails as a 403 after 30 seconds. ADR 0042 (CGU) stays blocked.
- Validation: the adapter is covered by unit tests with a fake browser (`src/Adapters/Browser/BrowserHttpAdapter.test.ts`) and by the wiring test (`src/Services/VendorCatalogService.test.ts`). The page script and a real challenge pass were not run in the development environment (no browser and no access to the site from it). `integration/statusinvest-browser.integration.test.ts` does this on the owner's machine with `INVESTMENT_MCP_BROWSER=on`, and runs only when that variable is on.
- Shutdown: `close()` releases the pages and the session. The runners do not call it yet; the browser is expected to close with the process through patchright's own exit handling. That is not verified and is a follow-up.

## Enabling another source later

The adapter is generic by origin, but no other source uses it now. The owner decides per source after testing it on his machine: a site blocked by a different mechanism (IP rules, a captcha, a login) may not pass the challenge at all.

To enable a source later:

1. Add a `buildXxxHttp(env)` in `VendorCatalogService` like `buildStatusInvestHttp`, with the host list of that vendor, and give the vendor's adapter that `HttpPort` when `INVESTMENT_MCP_BROWSER` is `on`.
2. Record the decision for that source in an ADR (an amendment of this one), with the local test that showed it passes.
3. Mind the profile: each adapter instance starts its own browser on `INVESTMENT_MCP_BROWSER_PROFILE_DIR`, and two browsers cannot share one persistent profile. Share one adapter instance across the sources of the same browser, or give each its own profile folder, before the second source is enabled.

## Alternatives

- Keep StatusInvest blocked (ADR 0018): the data stays missing for the owner.
- A browser the owner runs himself and a pasted export: manual, not a load.
- Node-side requests with browser-like headers: the TLS fingerprint and the challenge cookies are the block, and the Node stack does not carry them.
