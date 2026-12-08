import type { BrowserFetchAnswer } from "@/Protocols/BrowserProtocol.ts";
import type { FakeBrowserRun, FakePage, FakePageScript } from "@/Protocols/FakeBrowserProtocol.ts";

const OK_BODY_BASE64 = "b2s=";
const DEFAULT_TITLE = "StatusInvest";
const OK_ANSWER: BrowserFetchAnswer = { status: 200, isRedirect: false, bodyBase64: OK_BODY_BASE64 };

export class FakeBrowser {
  static build(script: FakePageScript = {}): FakeBrowserRun {
    const run: FakeBrowserRun = {
      launcher: (options) => {
        run.launches.push(options);
        return Promise.resolve({
          openPage: () => {
            const page = FakeBrowser.buildPage(script);
            run.pages.push(page);
            return Promise.resolve(page.port);
          },
          close: () => {
            run.sessionCloses += 1;
            return Promise.resolve();
          },
        });
      },
      launches: [],
      pages: [],
      sessionCloses: 0,
    };
    return run;
  }

  private static buildPage(script: FakePageScript): FakePage {
    const titles = script.titles ?? [DEFAULT_TITLE];
    const page: FakePage = {
      port: {
        goto: (url) => {
          page.visits.push(url);
          return Promise.resolve();
        },
        title: () => {
          const title = titles[Math.min(page.titleReads, titles.length - 1)] ?? DEFAULT_TITLE;
          page.titleReads += 1;
          return Promise.resolve(title);
        },
        isBlocked: () => Promise.resolve(script.isBlocked ?? false),
        fetch: (request) => {
          page.requests.push(request);
          return script.answer === undefined ? Promise.resolve(OK_ANSWER) : script.answer(request);
        },
        close: () => {
          page.closes += 1;
          return Promise.resolve();
        },
      },
      visits: [],
      requests: [],
      titleReads: 0,
      closes: 0,
    };
    return page;
  }
}
