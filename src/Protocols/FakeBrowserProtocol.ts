import type {
  BrowserFetchAnswer,
  BrowserFetchRequest,
  BrowserLaunchOptions,
  BrowserLauncherPort,
  BrowserPagePort,
} from "@/Protocols/BrowserProtocol.ts";

export type FakePage = {
  port: BrowserPagePort;
  visits: string[];
  requests: BrowserFetchRequest[];
  titleReads: number;
  closes: number;
};

export type FakePageScript = {
  titles?: readonly string[];
  isBlocked?: boolean;
  answer?: (request: BrowserFetchRequest) => Promise<BrowserFetchAnswer>;
};

export type FakeBrowserRun = {
  launcher: BrowserLauncherPort;
  launches: BrowserLaunchOptions[];
  pages: FakePage[];
  sessionCloses: number;
};
