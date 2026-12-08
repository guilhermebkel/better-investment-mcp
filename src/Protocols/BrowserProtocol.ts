export type ChallengeTitle = "Just a moment" | "Attention Required";

export type PageDocument = {
  body: { innerText: string } | null;
  querySelector(selector: string): unknown;
};

export type BrowserLaunchOptions = {
  channel: string;
  isHeadless: boolean;
  profileDir: string;
  executablePath?: string;
  args: string[];
};

export type BrowserFetchRequest = {
  url: string;
  method: "GET" | "POST";
  contentType?: string;
  body?: string;
};

export type BrowserFetchAnswer = {
  status: number;
  isRedirect: boolean;
  declaredBytes?: number;
  bodyBase64: string;
};

export type BrowserPagePort = {
  goto(url: string, timeoutMs: number): Promise<void>;
  title(): Promise<string>;
  isBlocked(): Promise<boolean>;
  fetch(request: BrowserFetchRequest): Promise<BrowserFetchAnswer>;
  close(): Promise<void>;
};

export type BrowserSessionPort = {
  openPage(): Promise<BrowserPagePort>;
  close(): Promise<void>;
};

export type BrowserFormBody = {
  contentType: string;
  body: string;
};

export type BrowserRequestInit = {
  method: "GET" | "POST";
  form?: FormData;
};

export type BrowserLauncherPort = (options: BrowserLaunchOptions) => Promise<BrowserSessionPort>;

export type BrowserHttpOptions = {
  allowedHosts: readonly string[];
  maxBytes?: number;
  timeoutMs?: number;
  challengeTimeoutMs?: number;
  launch: BrowserLaunchOptions;
  pause?: (ms: number) => Promise<void>;
};
