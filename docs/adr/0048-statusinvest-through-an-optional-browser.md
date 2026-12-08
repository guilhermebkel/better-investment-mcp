# StatusInvest through an optional, per-origin browser adapter

Date: 2026-12-07.

Status: accepted; implemented with this decision. It amends ADR 0018 (StatusInvest part) and applies the amendment of ADR 0032 ("Amendment of 2026-12-07") for StatusInvest only. Its default is changed by the owner's decision of 2026-12-08 (see Decision).

StatusInvest answers plain HTTP requests from this server with a Cloudflare challenge (HTTP 403), so its fundamentals and FII monthly fallback data are blocked (ADR 0015, ADR 0018). The owner uses the server only on his own machine, for himself, and has decided to read that site through a browser on that machine.

## Decision

- A new adapter, `BrowserHttpAdapter` in `src/Adapters/Browser/`, implements `HttpPort` with the same contract as `HttpAdapter`: the host list, the size limit, the timeout, the refusal of redirects and the same errors.
- It reads a site through one page per origin (scheme and host of the requested address). The first call to an origin opens a page there, navigates once to the root of that origin, and waits while the page title says a challenge ("Just a moment..."). The wait is polled once a second, up to 30 seconds. A block page does not clear by waiting: when the title is "Attention Required" or the page carries Cloudflare's block marker (a `cf-error` element or "Sorry, you have been blocked"), the call fails at once. Either way the call fails with a 403 error that names the host, so the StatusInvest adapter applies its existing 403 policy.
- Each request is a `fetch` that runs inside that page, same-origin, so the cookies the challenge set are sent with it. The adapter never sends requests from Node: the Node TLS stack and IP are not what the site sees from the browser.
- Calls are serialized per adapter, one at a time. `close()` closes the pages and the browser session.
- Only `https` addresses in the adapter's host list are read. Caller headers and `getCookies` and `downloadToFile` are refused as not supported.
- Default changed on 2026-12-08 by the owner's decision: `INVESTMENT_MCP_BROWSER` defaults to `auto`. Plain HTTP is tried first, and the browser is used only after a 403 from StatusInvest. The browser starts on the first 403, never before. `off` disables the browser and returns the plain `HttpAdapter` as before; `on` forces the browser for StatusInvest.
- Consequence for the published package: where Chrome or Chromium is installed, it now opens the browser after a 403 from StatusInvest. Where none is installed, the browser start fails and the 403 is returned with a short hint (the install command or `INVESTMENT_MCP_BROWSER_EXECUTABLE_PATH`, or `off` to silence it). This changes what ADR 0032 ("Amendment of 2026-12-07") and ADR 0025 (CVM) said about the default of the published package; both are amended to match. The acceptance scope stays the owner's personal local use. The reopen condition of ADR 0032 ("enabled for anyone other than the owner") is triggered by this default; the owner decided it knowingly and must confirm it.
- Owner decision: the default and the scope above are the owner's, recorded here as his decision.
- Options, all read in `EnvUtil`: `INVESTMENT_MCP_BROWSER_CHANNEL` (default `chrome`), `INVESTMENT_MCP_BROWSER_HEADLESS` (default `false`, a visible window, as the patchright README recommends), and `INVESTMENT_MCP_BROWSER_PROFILE_DIR` (default: a folder named `investment-mcp-browser-profile` in `INVESTMENT_MCP_CACHE_DIR`, or in the system temporary directory). No environment value is logged or put in an error.
- The browser is `patchright` 1.64.3 (Apache-2.0, Node 20 or later), pinned exactly in `optionalDependencies`. Only `src/Adapters/Browser/BrowserHttpAdapter.ts` imports it, and only dynamically, when the browser is started. The bundle keeps it external (`tsup.config.ts`), `pnpm check:licenses` checks it as a runtime package, and the lint rule for vendor SDKs allows the import only in that folder.
- The browser binary is not an npm package. The owner installs it on the machine that runs the server with `npx patchright install chrome`.
- `INVESTMENT_MCP_BROWSER_EXECUTABLE_PATH` (optional) is passed to the launch as `executablePath` and replaces the channel. A container has no Chrome from Google, so its variant uses the Chromium of its package.
- `INVESTMENT_MCP_BROWSER_ARGS` (optional) is a comma-separated list of extra browser arguments. It exists for `--no-sandbox`, which a container running the browser as a non-root user may need when it has no usable sandbox. That flag turns the browser's own isolation off; the operator sets it on purpose and the image does not set it.
- Docker: `Dockerfile` has a build argument `WITH_BROWSER`, `0` by default. `WITH_BROWSER=0` gives the image as it was: the stage that adds the browser is not used. `WITH_BROWSER=1` adds `chromium` (with `nss`, `freetype`, `harfbuzz`, `ca-certificates` and `ttf-freefont`) and sets `INVESTMENT_MCP_BROWSER_EXECUTABLE_PATH=/usr/bin/chromium` and `INVESTMENT_MCP_BROWSER_HEADLESS=true`. The operator still turns the browser on with `INVESTMENT_MCP_BROWSER=on`.
- Sources with the fallback (2026-12-08, owner's decision: every source that already answered 403): StatusInvest; IBGE SIDRA (`IbgeSectorAdapter`, host `apisidra.ibge.gov.br`); B3 listed, for the listing and the index membership (`B3ListingAdapter` and `B3IndexMembershipAdapter`, host `sistemaswebb3-listados.b3.com.br`). B3 Cotahist is not in the fallback: it reads files with `downloadToFile`, which the browser does not do. Anatel, ANS and CGU have no adapter (ADRs 0035, 0037 and 0042 stopped); the CGU source has a captcha, which is not solved and is not a case for the fallback.
- One shared browser (`VendorCatalogService.buildSharedBrowser`) serves all those sources, because two browsers cannot open the same persistent profile. Each source keeps its own plain `HttpAdapter` and, on the browser path, its own host list and size limit (`ScopedBrowserHttpAdapter`); the shared browser's own list is the union of the three hosts. Its limit and timeout are the largest of the sources (IBGE). A size check runs after the read, so memory use is bounded by that largest limit. All reads through the browser run one at a time.
- Mode `on` forces the browser for StatusInvest only; for the other sources it behaves as `auto`. Mode `off` disables the browser for every source. The owner's default is `auto`.
- Graceful degradation (2026-12-08): when the browser cannot start (patchright not installed, no Chrome or Chromium, or a launch that fails), the caller gets the vendor's original 403 with a short hint: the install command, `INVESTMENT_MCP_BROWSER_EXECUTABLE_PATH`, or `off` to silence it. The hint names no profile path and no environment value. The process tries the start once; later 403s get the same answer at once. Two log lines, to stderr through `LogUtil`: `browser_launch` (info, the first start) and `browser_unavailable` (warn, a failed start), each once per process.
- Mode `auto` (`INVESTMENT_MCP_BROWSER=auto`): StatusInvest is read with the plain HTTP adapter, and only a 403 from that call moves it to the browser (`FallbackHttpAdapter`, `src/Adapters/Browser/FallbackHttpAdapter.ts`). The browser starts on the first 403. `on` reads only through the browser; `off` (the default) uses the plain adapter only.
- The branch image workflow (`.github/workflows/preview.yml`) builds the variant (`WITH_BROWSER=1`) on every push to a branch other than `main` and on a manual deploy; the image is `<branch>`, one tag. The tag is the branch name in lowercase with every character a Docker tag does not allow replaced by `-`, so `feat/x` and `feat-x` produce the same tag and the later push replaces the earlier image. Deleting the branch deletes that tag: when no version has it, the job warns and succeeds; when the API call fails, the job fails. The release (`release.yml`) is not changed and builds the default image (`WITH_BROWSER=0`, no browser). The preview therefore carries Chromium, and the release does not. `INVESTMENT_MCP_BROWSER` stays `off` in both until the operator turns it on.

## Consequences

- Exception to the dependency rule (`AGENTS.md`, "A dependency that is not an npm package ... is pinned in the setup and in the Dockerfile"): the Chrome binary that patchright drives is installed by the owner and is not pinned or checked by the harness. Its only effect is when `INVESTMENT_MCP_BROWSER=on`; the adapter fails with a message that names the install command when it is missing.
- The default Docker image does not include the browser, and the release image is the default one. Only the `WITH_BROWSER=1` variant has Chromium. The `patchright` package is installed in every image as an optional dependency (its JavaScript only); with the browser off it is never loaded.
- Exception to the system-tool rule (`AGENTS.md`: a system tool is named in `scripts/ensure-tools.mjs` and in the Dockerfile): the Chromium of the variant is named in the Dockerfile only. `pnpm ensure-deps` checks the tools the code calls on a developer's machine, and a developer does not need Chromium from the package manager (the owner's local browser is the patchright channel). Listing it there would fail the setup of every developer.
- The variant does not change the release. The variant's Chromium runs as the container's non-root user; if the sandbox cannot start there, the operator adds `--no-sandbox` through `INVESTMENT_MCP_BROWSER_ARGS` and accepts the weaker isolation.
- The block depends on the client and on the address, so the case for the browser is conditional. Evidence from the development container, reported by the tester: the plain HttpAdapter with the User-Agent `PostmanRuntime/7.44.1` loaded StatusInvest (90 lines in 1.3 s), while a plain `curl` from the same container got 403. An earlier run of the browser from a datacenter address was refused by Cloudflare as well. The browser is therefore a fallback for a plain call that gets 403 (mode `auto`), not a rule that StatusInvest always blocks. The final check is on the owner's machine and on CapRover, from the owner's address.
- The browser profile folder holds the cookies of the sites it visits. It is written only with the browser on, it is kept outside the repository, and it is the only new place the server writes (`AGENTS.md`, rules on writes).
- The rule "the server never bypasses a block" (ADR 0018, ADR 0025) is amended for StatusInvest only, as ADR 0032 describes. Every other source keeps it.
- Captcha pages are not solved. A page that asks for a captcha does not pass the title check and fails as a 403 after 30 seconds. ADR 0042 (CGU) stays blocked.
- Validation: the adapter is covered by unit tests with a fake browser (`src/Adapters/Browser/BrowserHttpAdapter.test.ts`) and by the wiring test (`src/Services/VendorCatalogService.test.ts`). The page script and a real challenge pass were not run in the development environment (no browser and no access to the site from it). `integration/statusinvest-browser.integration.test.ts` does this on the owner's machine with `INVESTMENT_MCP_BROWSER=on`, and runs only when that variable is on.
- Shutdown: the stdio runner calls `close()` when the client closes stdin or the process gets SIGINT or SIGTERM; the HTTP runner calls it when it stops. Whether patchright also closes the Chrome process on an abrupt exit is not verified. Known limit, observed by the tester with the browser open: SIGINT during a load exits with code 130 (patchright's behaviour); SIGTERM and the end of stdin exit with code 0.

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

## Verification of 2026-12-08

Verified:

- From the development container, a plain GET with a PostmanRuntime/7.44.1 user agent passed for IBGE SIDRA table 6449, B3 IGPTW GetPortfolioDay, and StatusInvest `getcaixa` and `companytickerprovents`.
- On CapRover (Hetzner), with plain HTTP and the browser off, StatusInvest WEGE3 loaded 150 rows.
- Plain curl still gets a 403 from StatusInvest.
- The fallback, with a real Chromium against local pages: a challenge page passes, a block page does not, the limits hold (30 seconds, the host list, the size), the browser is serialized per origin, and close works.

Not verified:

- The fallback against a real Cloudflare block.
- Alpine Chromium running a page in the Docker image.
- That the default image is identical to the one before the browser was added.

ADR 0042 (CGU) is partly superseded by ADR 0049. The CGU host is not read through the browser: it has no fallback.
