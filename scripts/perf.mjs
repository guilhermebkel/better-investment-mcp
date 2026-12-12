import { createServer } from "node:http";
import { readFileSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { pathToFileURL } from "node:url";
import * as chromeLauncher from "chrome-launcher";
import lighthouse from "lighthouse";
import desktopConfig from "lighthouse/core/config/desktop-config.js";

const SITE_DIR = join(process.cwd(), "site");
export const PERF_PORT = 3112;
export const PERF_ROUTES = ["/"];
// Why: the scores are Lighthouse's 0 to 1 category scores; accessibility is 1 because a lower score is a finding, not a budget.
export const SCORE_BUDGETS = { "performance": 0.9, "accessibility": 1, "best-practices": 0.95, "seo": 0.95 };
// Why: the timings are read on the phone profile only, where the page is slowest; they are in the units Lighthouse reports (ms, unitless CLS).
export const MOBILE_TIMING_BUDGETS = {
  "largest-contentful-paint": 2000,
  "cumulative-layout-shift": 0.02,
  "total-blocking-time": 300,
};
// Why: one Lighthouse run can spike on the CI runner, so each profile runs this many times and the median of each number is the one checked.
export const RUNS_PER_PROFILE = 3;
// Why: the owner's tag loader is outside this repository; blocked as in the other sites, so its third-party chain does not move the timings.
export const BLOCKED_URL_PATTERNS = ["*static.guilherr.me*"];
const SERVER_ATTEMPTS = 100;
const SERVER_RETRY_MS = 100;
const SORT_PAIR = 2;
const NOT_FOUND = 404;
const OK = 200;
// Why: the phone profile is Lighthouse's default; the desktop profile is its desktop config.
const PROFILE_CONFIG = { mobile: undefined, desktop: desktopConfig };
const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

export const findBudgetFailures = ({ route, profile, scores, timings }) => {
  const label = `${route} (${profile})`;
  const scoreFailures = Object.entries(SCORE_BUDGETS)
    .filter(([category, budget]) => scores[category] < budget)
    .map(([category, budget]) => `${label} ${category} ${scores[category]} < ${budget}`);
  const timingFailures = Object.entries(MOBILE_TIMING_BUDGETS)
    .filter(([audit, budget]) => profile === "mobile" && timings[audit] > budget)
    .map(([audit, budget]) => `${label} ${audit} ${timings[audit]} > ${budget}`);
  return [...scoreFailures, ...timingFailures];
};

export const findMedian = (values) => {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / SORT_PAIR);
  if (sorted.length % SORT_PAIR === 0) {
    return (sorted[middle - 1] + sorted[middle]) / SORT_PAIR;
  }
  return sorted[middle];
};

const findMedianOf = (results, group, name) => findMedian(results.map((result) => result[group][name]));

export const readMedianResult = (results) => {
  const scores = Object.fromEntries(
    Object.keys(SCORE_BUDGETS).map((category) => [category, findMedianOf(results, "scores", category)]),
  );
  const timings = Object.fromEntries(
    Object.keys(MOBILE_TIMING_BUDGETS).map((audit) => [audit, findMedianOf(results, "timings", audit)]),
  );
  return { scores, timings };
};

const readResult = (lhr) => {
  const scores = Object.fromEntries(Object.entries(lhr.categories).map(([name, category]) => [name, category.score]));
  const timings = Object.fromEntries(
    Object.keys(MOBILE_TIMING_BUDGETS).map((audit) => [audit, lhr.audits[audit].numericValue]),
  );
  return { scores, timings };
};

export const resolveSiteFile = (urlPath) => {
  // Why: the site is served as the static files GitHub Pages serves; the server only maps a path to a file of site/, and refuses any path outside it.
  const relativePath = decodeURIComponent(urlPath.split("?")[0]);
  const file = normalize(join(SITE_DIR, relativePath.endsWith("/") ? `${relativePath}index.html` : relativePath));
  if (!file.startsWith(`${SITE_DIR}${sep}`)) {
    return undefined;
  }
  return statSync(file, { throwIfNoEntry: false })?.isFile() === true ? file : undefined;
};

const startSiteServer = () => {
  const server = createServer((request, response) => {
    const file = resolveSiteFile(request.url ?? "/");
    if (file === undefined) {
      response.writeHead(NOT_FOUND).end();
      return;
    }
    response.writeHead(OK, { "content-type": CONTENT_TYPES[extname(file)] ?? "application/octet-stream" });
    response.end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(PERF_PORT, () => resolve(server)));
};

const waitForServer = async (url) => {
  // Why: the server starts in the background; the loop retries the connection, it does not sleep for a fixed time.
  for (let attempt = 0; attempt < SERVER_ATTEMPTS; attempt += 1) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, SERVER_RETRY_MS));
    }
  }
  throw new Error(`perf: the server at ${url} did not start.`);
};

const startChrome = async () => {
  try {
    // Why: chrome-launcher finds the installed Chrome, or the one CHROME_PATH names; the CI runner has Google Chrome.
    return await chromeLauncher.launch({ chromeFlags: ["--headless=new", "--no-sandbox"] });
  } catch (error) {
    throw new Error(`perf: Chrome cannot start (${error.message}). Install Google Chrome or set CHROME_PATH.`, { cause: error });
  }
};

const runProfiles = async ({ chrome, route }) => {
  const failures = [];
  for (const profile of Object.keys(PROFILE_CONFIG)) {
    const flags = { port: chrome.port, output: "json", logLevel: "error", blockedUrlPatterns: BLOCKED_URL_PATTERNS };
    const results = [];
    for (let run = 0; run < RUNS_PER_PROFILE; run += 1) {
      const runnerResult = await lighthouse(`http://localhost:${PERF_PORT}${route}`, flags, PROFILE_CONFIG[profile]);
      results.push(readResult(runnerResult.lhr));
    }
    const { scores, timings } = readMedianResult(results);
    const summary = `${route} ${profile} (median of ${RUNS_PER_PROFILE}): ${JSON.stringify(scores)} ${JSON.stringify(timings)}`;
    process.stdout.write(`${summary}\n`);
    failures.push(...findBudgetFailures({ route, profile, scores, timings }));
  }
  return failures;
};

const isMain = () => process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain()) {
  const server = await startSiteServer();
  const failures = [];
  let chrome;
  try {
    chrome = await startChrome();
    await waitForServer(`http://localhost:${PERF_PORT}/`);
    for (const route of PERF_ROUTES) {
      failures.push(...(await runProfiles({ chrome, route })));
    }
  } finally {
    await chrome?.kill();
    server.close();
  }
  for (const failure of failures) {
    process.stderr.write(`over budget: ${failure}\n`);
  }
  if (failures.length > 0) {
    process.exit(1);
  }
}
