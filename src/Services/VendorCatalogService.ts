import type { WorkQueuePort } from "@/Protocols/WorkQueueProtocol.ts";
import { BrowserHttpAdapter } from "@/Adapters/Browser/BrowserHttpAdapter.ts";
import { FallbackHttpAdapter } from "@/Adapters/Browser/FallbackHttpAdapter.ts";
import { ScopedBrowserHttpAdapter } from "@/Adapters/Browser/ScopedBrowserHttpAdapter.ts";
import { BcbIfDataAdapter } from "@/Adapters/Bcb/BcbIfDataAdapter.ts";
import { CguSanctionsAdapter } from "@/Adapters/Cgu/CguSanctionsAdapter.ts";
import { GdeltAdapter } from "@/Adapters/Gdelt/GdeltAdapter.ts";
import { ConsumidorGovAdapter } from "@/Adapters/ConsumidorGov/ConsumidorGovAdapter.ts";
import { B3IndexMembershipAdapter } from "@/Adapters/B3/B3IndexMembershipAdapter.ts";
import { B3ListingAdapter } from "@/Adapters/B3/B3ListingAdapter.ts";
import { B3CotahistAdapter } from "@/Adapters/B3/B3CotahistAdapter.ts";
import { BcbAdapter } from "@/Adapters/Bcb/BcbAdapter.ts";
import { BcbFocusAdapter } from "@/Adapters/Bcb/BcbFocusAdapter.ts";
import { CvmAdapter } from "@/Adapters/Cvm/CvmAdapter.ts";
import { CvmDocumentAdapter } from "@/Adapters/Cvm/CvmDocumentAdapter.ts";
import { CvmFundMonthlyAdapter } from "@/Adapters/Cvm/CvmFundMonthlyAdapter.ts";
import { CvmFundAdapter } from "@/Adapters/Cvm/CvmFundAdapter.ts";
import { CvmDisclosureAdapter } from "@/Adapters/Cvm/CvmDisclosureAdapter.ts";
import { CvmProceedingsAdapter } from "@/Adapters/Cvm/CvmProceedingsAdapter.ts";
import { CvmRegistryAdapter } from "@/Adapters/Cvm/CvmRegistryAdapter.ts";
import { BcbPtaxAdapter } from "@/Adapters/Bcb/BcbPtaxAdapter.ts";
import { CvmStatementAdapter } from "@/Adapters/Cvm/CvmStatementAdapter.ts";
import { CvmTickerAdapter } from "@/Adapters/Cvm/CvmTickerAdapter.ts";
import { FnetAdapter } from "@/Adapters/Fnet/FnetAdapter.ts";
import { FnetDocumentAdapter } from "@/Adapters/Fnet/FnetDocumentAdapter.ts";
import { DEFAULT_BROWSER_CHANNEL, DEFAULT_BROWSER_MODE } from "@/Schemas/EnvSchema.ts";
import { HttpAdapter } from "@/Adapters/Http/HttpAdapter.ts";
import { IbgeSectorAdapter } from "@/Adapters/Ibge/IbgeSectorAdapter.ts";
import { StatusInvestAdapter } from "@/Adapters/StatusInvest/StatusInvestAdapter.ts";
import { TesouroAdapter } from "@/Adapters/Tesouro/TesouroAdapter.ts";
import { YahooAdapter } from "@/Adapters/Yahoo/YahooAdapter.ts";
import { YfinanceAdapter } from "@/Adapters/Yfinance/YfinanceAdapter.ts";
import type { Env } from "@/Protocols/EnvProtocol.ts";
import type { HttpOptions, HttpPort } from "@/Protocols/HttpProtocol.ts";
import type { VendorCatalogRuntime } from "@/Protocols/VendorCatalogProtocol.ts";
import type { CategoryToVendors } from "@/Protocols/ProviderProtocol.ts";
import type { BrowserLaunchOptions, BrowserLauncherPort } from "@/Protocols/BrowserProtocol.ts";
import { ProviderRegistryService } from "@/Services/ProviderRegistryService.ts";
import { join } from "node:path";
import { tmpdir } from "node:os";

const CVM_FILE_TIMEOUT_MS = 120_000;
const IBGE_MAX_RESPONSE_BYTES = 20_971_520;
const IBGE_TIMEOUT_MS = 60_000;
const CONSUMIDOR_GOV_MAX_FILE_BYTES = 33_554_432;
const CONSUMIDOR_GOV_TIMEOUT_MS = 120_000;
const BCB_IFDATA_MAX_RESPONSE_BYTES = 16_777_216;
const BCB_IFDATA_TIMEOUT_MS = 60_000;
const GDELT_MAX_RESPONSE_BYTES = 8_388_608;
const GDELT_TIMEOUT_MS = 60_000;

const BROWSER_PROFILE_DIRECTORY = "investment-mcp-browser-profile";

export class VendorCatalogService {
  static buildStatusInvestHttp(env: Env, launcher?: BrowserLauncherPort): HttpPort {
    return VendorCatalogService.buildStatusInvestWith(env, VendorCatalogService.buildSharedBrowser(env, launcher));
  }

  static buildSharedBrowser(env: Env, launcher?: BrowserLauncherPort): BrowserHttpAdapter {
    // Why: one browser serves every source with a fallback, because two browsers cannot open the same persistent profile (ADR 0048).
    return new BrowserHttpAdapter({
      allowedHosts: [StatusInvestAdapter.HOST, IbgeSectorAdapter.HOST, B3ListingAdapter.HOST],
      maxBytes: IBGE_MAX_RESPONSE_BYTES,
      timeoutMs: IBGE_TIMEOUT_MS,
      launch: VendorCatalogService.buildBrowserLaunch(env),
    }, launcher);
  }

  static buildStatusInvestWith(env: Env, browser: BrowserHttpAdapter): HttpPort {
    return VendorCatalogService.buildVendorHttp(env, browser, { allowedHosts: [StatusInvestAdapter.HOST] }, true);
  }

  static buildVendorHttp(
    env: Env,
    browser: BrowserHttpAdapter,
    options: HttpOptions,
    isBrowserForced = false,
  ): HttpPort {
    // Why: a source with a fallback reads plain HTTP first and the browser only after a 403 (ADR 0048). off disables the browser;
    // on forces it, and only for a source that asks for it (StatusInvest).
    const scoped = new ScopedBrowserHttpAdapter(browser, options);
    const buildWithFallback = (): HttpPort => new FallbackHttpAdapter(new HttpAdapter(options), scoped);
    const browserModeToHttpBuilder: Record<NonNullable<Env["INVESTMENT_MCP_BROWSER"]>, () => HttpPort> = {
      off: () => new HttpAdapter(options),
      on: () => (isBrowserForced ? scoped : buildWithFallback()),
      auto: buildWithFallback,
    };
    return browserModeToHttpBuilder[env.INVESTMENT_MCP_BROWSER ?? DEFAULT_BROWSER_MODE]();
  }

  private static buildBrowserLaunch(env: Env): BrowserLaunchOptions {
    const cacheDir = env.INVESTMENT_MCP_CACHE_DIR ?? tmpdir();
    const profileDir = env.INVESTMENT_MCP_BROWSER_PROFILE_DIR ?? join(cacheDir, BROWSER_PROFILE_DIRECTORY);
    const executablePath = env.INVESTMENT_MCP_BROWSER_EXECUTABLE_PATH;
    return {
      channel: env.INVESTMENT_MCP_BROWSER_CHANNEL ?? DEFAULT_BROWSER_CHANNEL,
      isHeadless: env.INVESTMENT_MCP_BROWSER_HEADLESS ?? false,
      profileDir,
      ...(executablePath === undefined ? {} : { executablePath }),
      args: env.INVESTMENT_MCP_BROWSER_ARGS ?? [],
    };
  }

  static buildRuntime(env: Env, heavyQueue: WorkQueuePort, launcher?: BrowserLauncherPort): VendorCatalogRuntime {
    // Why: the adapters are built here, in a service, because the entry points in src/Setup/ never import an adapter.
    const sharedBrowser = VendorCatalogService.buildSharedBrowser(env, launcher);
    const yahooHttp = new HttpAdapter({ allowedHosts: YahooAdapter.HOSTS, headers: YahooAdapter.HEADERS });
    const bcbHttp = new HttpAdapter({ allowedHosts: [BcbAdapter.HOST] });
    const cvmHttp = new HttpAdapter({
      allowedHosts: [CvmAdapter.HOST],
      maxBytes: CvmAdapter.MAX_FILE_BYTES,
      timeoutMs: CVM_FILE_TIMEOUT_MS,
    });
    // Why: FNET listings are read from the FNET host (ADR 0015); a document link is read as the filing names it, with the size limit and timeout.
    const fnetHttp = new HttpAdapter({ allowedHosts: [FnetAdapter.HOST], maxBytes: FnetAdapter.MAX_FILE_BYTES });
    const fnetDocumentHttp = new HttpAdapter({
      allowedHosts: [],
      isAnyHostAllowed: true,
      maxBytes: FnetDocumentAdapter.MAX_DOCUMENT_BYTES,
      timeoutMs: FnetDocumentAdapter.TIMEOUT_MS,
    });
    const cvmDocumentHttp = new HttpAdapter({
      allowedHosts: [],
      isAnyHostAllowed: true,
      userAgent: CvmDocumentAdapter.USER_AGENT,
      maxBytes: CvmDocumentAdapter.MAX_DOCUMENT_BYTES,
      timeoutMs: CvmDocumentAdapter.TIMEOUT_MS,
    });
    const tesouroHttp = new HttpAdapter({
      allowedHosts: [TesouroAdapter.HOST],
      maxBytes: TesouroAdapter.MAX_FILE_BYTES,
      timeoutMs: TesouroAdapter.TIMEOUT_MS,
    });
    const focusHttp = new HttpAdapter({
      allowedHosts: [BcbFocusAdapter.HOST],
      maxBytes: BcbFocusAdapter.MAX_RESPONSE_BYTES,
      timeoutMs: BcbFocusAdapter.TIMEOUT_MS,
    });
    // Why: one ticker-to-CNPJ lookup serves every CVM adapter, so the company list is read once for all of them.
    const b3Http = VendorCatalogService.buildVendorHttp(env, sharedBrowser, { allowedHosts: [B3ListingAdapter.HOST] });
    const b3Listing = new B3ListingAdapter(b3Http);
    const consumidorGovHttp = new HttpAdapter({
      allowedHosts: [ConsumidorGovAdapter.HOST],
      maxBytes: CONSUMIDOR_GOV_MAX_FILE_BYTES,
      timeoutMs: CONSUMIDOR_GOV_TIMEOUT_MS,
    });
    const bcbIfDataHttp = new HttpAdapter({
      allowedHosts: [BcbIfDataAdapter.HOST],
      maxBytes: BCB_IFDATA_MAX_RESPONSE_BYTES,
      timeoutMs: BCB_IFDATA_TIMEOUT_MS,
    });
    const gdeltHttp = new HttpAdapter({
      allowedHosts: [GdeltAdapter.HOST],
      maxBytes: GDELT_MAX_RESPONSE_BYTES,
      timeoutMs: GDELT_TIMEOUT_MS,
    });
    const ibgeHttp = VendorCatalogService.buildVendorHttp(env, sharedBrowser, {
      allowedHosts: [IbgeSectorAdapter.HOST],
      maxBytes: IBGE_MAX_RESPONSE_BYTES,
      timeoutMs: IBGE_TIMEOUT_MS,
    });
    const b3CotahistHttp = new HttpAdapter({
      allowedHosts: [B3CotahistAdapter.HOST],
      maxBytes: B3CotahistAdapter.MAX_FILE_BYTES,
      timeoutMs: B3CotahistAdapter.TIMEOUT_MS,
    });
    // Why: the CGU file host is listed exactly; a 403 on a date is an absent file (ADR 0049), so no browser fallback is given to it.
    const cguHttp = new HttpAdapter({
      allowedHosts: [CguSanctionsAdapter.HOST],
      maxBytes: CguSanctionsAdapter.MAX_FILE_BYTES,
      timeoutMs: CVM_FILE_TIMEOUT_MS,
    });
    const findFundCnpj = async (ticker: string): Promise<string | undefined> => {
      return (await b3Listing.findFund(ticker))?.legalId;
    };
    const cvmTicker = new CvmTickerAdapter(cvmHttp, CvmAdapter.BASE_URL, undefined, findFundCnpj);
    // Why: the company names are read by the registry and by the proceedings, so one instance serves both.
    const cvmRegistry = new CvmRegistryAdapter(cvmHttp, cvmTicker.resolveCnpj);
    const statusInvestHttp = VendorCatalogService.buildStatusInvestWith(env, sharedBrowser);
    const catalog: CategoryToVendors = {
      ...ProviderRegistryService.buildEmptyCatalog(),
      quotes: {
        yahoo: new YahooAdapter("quotes", yahooHttp),
        yfinance: new YfinanceAdapter("quotes", { workQueue: heavyQueue, python: env.INVESTMENT_MCP_PYTHON }),
        b3: new B3CotahistAdapter(b3CotahistHttp),
      },
      dividends: {
        yahoo: new YahooAdapter("dividends", yahooHttp),
        yfinance: new YfinanceAdapter("dividends", { workQueue: heavyQueue, python: env.INVESTMENT_MCP_PYTHON }),
      },
      fundamentals: { statusinvest: new StatusInvestAdapter("fundamentals", statusInvestHttp) },
      fund_data: {
        statusinvest: new StatusInvestAdapter("fund_data", statusInvestHttp),
        cvm: new CvmFundMonthlyAdapter(cvmHttp, cvmTicker.resolveCnpj),
      },
      filings: {
        cvm: new CvmAdapter(cvmHttp, cvmTicker.resolveCnpj),
        fnet: new FnetAdapter(fnetHttp, cvmTicker.resolveCnpj),
      },
      statements: { cvm: new CvmStatementAdapter(cvmHttp, cvmTicker.resolveCnpj) },
      documents: {
        cvm: new CvmDocumentAdapter(cvmDocumentHttp),
        fnet: new FnetDocumentAdapter(fnetDocumentHttp),
      },
      macro: { bcb: new BcbAdapter(bcbHttp) },
      treasury: { tesouro: new TesouroAdapter(tesouroHttp) },
      expectations: { bcb: new BcbFocusAdapter(focusHttp) },
      identifiers: { b3: b3Listing },
      registry: { cvm: cvmRegistry },
      fx: { bcb: new BcbPtaxAdapter(focusHttp) },
      fund: { cvm: new CvmFundAdapter(cvmHttp) },
      disclosures: { cvm: new CvmDisclosureAdapter(cvmHttp, cvmTicker.resolveCnpj) },
      proceedings: {
        cvm: new CvmProceedingsAdapter(cvmHttp, cvmTicker.resolveCnpj, (cnpj) => cvmRegistry.readNames(cnpj)),
      },
      sector: { ibge: new IbgeSectorAdapter(ibgeHttp) },
      index_membership: { b3: new B3IndexMembershipAdapter(b3Http) },
      complaints: { consumidor_gov: new ConsumidorGovAdapter(consumidorGovHttp) },
      banking: { bcb: new BcbIfDataAdapter(bcbIfDataHttp, cvmTicker.resolveCnpj) },
      news: { gdelt: new GdeltAdapter(gdeltHttp) },
      sanctions: { cgu: new CguSanctionsAdapter(cguHttp, cvmTicker.resolveCnpj) },
    };
    return {
      catalog,
      close: async () => {
        // Why: only the browser holds a process of its own; it is closed once here, for every source that shares it.
        await sharedBrowser.close();
      },
    };
  }
}
