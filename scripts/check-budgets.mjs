import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const SITE_DIR = join(process.cwd(), "site");
const BYTES_PER_KIB = 1024;
// Why: each ceiling is the measured size of the page plus a short margin; a raise needs a reason in the PR (docs/seo-standards.md, "Performance and budgets").
const BUDGET_KIB = { html: 10, css: 6.5, js: 1.5, images: 256, fonts: 64 };
const IMAGE_EXTENSIONS = new Set([".png", ".ico", ".svg", ".webp", ".jpg", ".jpeg"]);
const FONT_EXTENSION = ".woff2";
const STYLE_BLOCK = /<style\b[^>]*>([\s\S]*?)<\/style>/gu;
const SCRIPT_BLOCK = /<script\b([^>]*)>([\s\S]*?)<\/script>/gu;
const FONT_FACE = /@font-face\s*\{([^}]*)\}/gu;
const FIRST_URL = /url\(["']?([^"')]+)/u;
const FONT_DISPLAY = /font-display:\s*(swap|optional)/u;
const PRELOAD_LINK = /<link rel="preload"[^>]*href="([^"]+)"/gu;
const EXTERNAL_FONT_HOST = /https:\/\/fonts\.(googleapis|gstatic)\.com[^"'\s)]*/gu;
const JSON_LD_TYPE = /type="application\/ld\+json"/u;
const FIRST_MATCH = 1;
const ATTRIBUTES_GROUP = 1;
const CONTENT_GROUP = 2;

export const convertKibToBytes = (kib) => Math.round(kib * BYTES_PER_KIB);

export const measureGzipSize = (content) => gzipSync(content).length;

const measureTextGzip = (text) => measureGzipSize(Buffer.from(text));

export const collectInlineCss = (html) => [...html.matchAll(STYLE_BLOCK)].map((match) => match[FIRST_MATCH]).join("\n");

export const collectInlineJs = (html) => {
  // Why: a JSON-LD block is data for crawlers, not code the browser runs, so it does not count as script.
  return [...html.matchAll(SCRIPT_BLOCK)]
    .filter((match) => !JSON_LD_TYPE.test(match[ATTRIBUTES_GROUP]))
    .map((match) => match[CONTENT_GROUP])
    .join("\n");
};

export const collectMarkup = (html) => html.replace(STYLE_BLOCK, "").replace(SCRIPT_BLOCK, "");

export const findOverBudget = ({ name, bytes, budgetKib }) => {
  const budget = convertKibToBytes(budgetKib);
  return bytes > budget ? [`${name}: ${bytes} bytes > ${budget} (budget ${budgetKib} KiB)`] : [];
};

export const findFontProblems = (css) => {
  // Why: each @font-face loads woff2 first (the smallest format a browser reads), names a unicode-range (a subset of one script) and a font-display, so text shows while the file loads.
  return [...css.matchAll(FONT_FACE)].flatMap((match) => {
    const block = match[FIRST_MATCH];
    const firstUrl = FIRST_URL.exec(block)?.[FIRST_MATCH] ?? "(no url)";
    return [
      ...(firstUrl.endsWith(FONT_EXTENSION) ? [] : [`font: first format is not woff2: ${firstUrl}`]),
      ...(block.includes("unicode-range") ? [] : [`font: no unicode-range (not a subset): ${firstUrl}`]),
      ...(FONT_DISPLAY.test(block) ? [] : [`font: no font-display swap or optional: ${firstUrl}`]),
    ];
  });
};

export const findExternalAssets = (html) => {
  // Why: the page loads its fonts from this site; a font host outside it is a request the visitor does not need.
  return [...html.matchAll(EXTERNAL_FONT_HOST)].map((match) => `external font: ${match[0]}`);
};

const listFiles = (directory) => {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
};

const readGzipTotal = (files) => files.reduce((total, file) => total + measureGzipSize(readFileSync(file)), 0);

const readFileTotal = (files) => files.reduce((total, file) => total + statSync(file).size, 0);

const findMissingPreloads = (html, siteDir) => {
  return [...html.matchAll(PRELOAD_LINK)]
    .map((match) => match[FIRST_MATCH])
    .filter((href) => !existsSync(join(siteDir, href)))
    .map((href) => `preload: ${href} has no file`);
};

const isMain = () =>
  process.argv[FIRST_MATCH] !== undefined && import.meta.url === pathToFileURL(process.argv[FIRST_MATCH]).href;

export const checkBudgets = (siteDir = SITE_DIR) => {
  const html = readFileSync(join(siteDir, "index.html"), "utf8");
  const files = listFiles(siteDir);
  const images = files.filter((file) => IMAGE_EXTENSIONS.has(extname(file)));
  const fonts = files.filter((file) => extname(file) === FONT_EXTENSION);
  const sizes = {
    html: measureTextGzip(collectMarkup(html)),
    css: measureTextGzip(collectInlineCss(html)),
    js: measureTextGzip(collectInlineJs(html)),
    images: readGzipTotal(images),
    fonts: readFileTotal(fonts),
  };
  const overs = Object.entries(BUDGET_KIB).flatMap(([name, budgetKib]) =>
    findOverBudget({ bytes: sizes[name], budgetKib, name }),
  );
  const fontProblems = findFontProblems(collectInlineCss(html));
  const problems = [
    ...overs,
    ...fontProblems,
    ...findExternalAssets(html),
    ...findMissingPreloads(html, siteDir),
  ];
  return { sizes, problems };
};

if (isMain()) {
  const { sizes, problems } = checkBudgets();
  process.stdout.write(`check-budgets: ${JSON.stringify(sizes)} (bytes; html, css, js, images gzip; fonts raw).\n`);
  if (problems.length > 0) {
    process.stderr.write(`${problems.join("\n")}\n`);
    process.exit(1);
  }
}
