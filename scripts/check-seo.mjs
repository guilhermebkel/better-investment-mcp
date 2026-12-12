import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";

const SITE_DIR = join(process.cwd(), "site");
const TITLE_MIN = 10;
const TITLE_MAX = 65;
const DESCRIPTION_MIN = 70;
const DESCRIPTION_MAX = 175;
const MAIN_TEXT_MIN = 1000;
const SHARE_IMAGE_WIDTH = 1200;
const SHARE_IMAGE_HEIGHT = 630;
const PNG_SIGNATURE = "89504e470d0a1a0a";
const PNG_SIGNATURE_BYTES = 8;
const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;
const FIRST_MATCH = 1;
const LOC_PATTERN = /<loc>([^<]*)<\/loc>/gu;
const LASTMOD_PATTERN = /<lastmod>([^<]*)<\/lastmod>/gu;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;
const LLMS_LINK_PATTERN = /\]\((https?:\/\/[^)\s]+)\)/gu;
const LLMS_SUMMARY_PATTERN = /^> \S/mu;
const NOINDEX_PATTERN = /noindex/iu;
const QUERY_OR_FRAGMENT = /[?#]/u;
const OPEN_GRAPH_TAGS = [
  "og:title",
  "og:description",
  "og:url",
  "og:type",
  "og:site_name",
  "og:image",
  "og:image:width",
  "og:image:height",
  "og:image:alt",
];
const TWITTER_TAGS = ["twitter:card", "twitter:title", "twitter:description", "twitter:image"];
const EXPECTED_JSON_LD_TYPES = ["WebSite", "Person", "SoftwareApplication", "WebPage", "FAQPage"];
// Why: the crawlers of docs/seo-standards.md ("Crawlers") are allowed on purpose; a Disallow for any of them, or for every crawler (*), fails the check.
const ROBOTS_AGENTS = [
  "*",
  "googlebot",
  "bingbot",
  "oai-searchbot",
  "chatgpt-user",
  "gptbot",
  "claude-searchbot",
  "claude-user",
  "claudebot",
  "perplexitybot",
  "perplexity-user",
  "google-extended",
  "applebot",
  "applebot-extended",
  "ccbot",
];

const normalize = (text) => text.replace(/\s+/gu, " ").trim();

const failWhen = (condition, message) => (condition ? [message] : []);

const readText = (siteDir, name) => readFileSync(join(siteDir, name), "utf8");

export const readPngSize = (buffer) => {
  // Why: the share image is read from its IHDR chunk, so a file that is not the PNG the tags name fails the check, not a social card.
  if (buffer.subarray(0, PNG_SIGNATURE_BYTES).toString("hex") !== PNG_SIGNATURE) {
    return null;
  }
  return { width: buffer.readUInt32BE(PNG_WIDTH_OFFSET), height: buffer.readUInt32BE(PNG_HEIGHT_OFFSET) };
};

const readMetaContent = (document, attribute, name) => {
  return document.querySelector(`meta[${attribute}="${name}"]`)?.getAttribute("content") ?? undefined;
};

const readPathOf = (url, origin) => url.slice(origin.length).split(QUERY_OR_FRAGMENT)[0];

const readNodes = (value) => (Array.isArray(value["@graph"]) ? value["@graph"] : [value]);

export const checkHead = (document) => {
  const title = normalize(document.querySelector("title")?.textContent ?? "");
  const description = readMetaContent(document, "name", "description") ?? "";
  const h1Count = document.querySelectorAll("h1").length;
  return [
    ...failWhen(h1Count !== 1, `h1: ${h1Count} found, expected one`),
    ...failWhen(title.length < TITLE_MIN || title.length > TITLE_MAX, `title: ${title.length} characters, expected ${TITLE_MIN}-${TITLE_MAX}`),
    ...failWhen(
      description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX,
      `description: ${description.length} characters, expected ${DESCRIPTION_MIN}-${DESCRIPTION_MAX}`,
    ),
    ...failWhen(!(document.documentElement.getAttribute("lang") ?? "").trim(), "html lang: missing"),
    ...failWhen(NOINDEX_PATTERN.test(readMetaContent(document, "name", "robots") ?? ""), "robots: noindex is not allowed on this page"),
  ];
};

export const checkCanonical = (document, origin) => {
  const canonicals = [...document.querySelectorAll("link[rel=\"canonical\"]")].map((link) => link.getAttribute("href") ?? "");
  const canonical = canonicals[0] ?? "";
  return [
    ...failWhen(canonicals.length !== 1 || !canonical.startsWith(`${origin}/`), "canonical: must be one absolute https URL on the site"),
    ...failWhen(canonicals.length === 1 && readMetaContent(document, "property", "og:url") !== canonical, "og:url: must equal the canonical URL"),
  ];
};

const findMissingTags = (document) => {
  const openGraph = OPEN_GRAPH_TAGS.map((tag) => [tag, readMetaContent(document, "property", tag)]);
  const twitter = TWITTER_TAGS.map((tag) => [tag, readMetaContent(document, "name", tag)]);
  return [...openGraph, ...twitter]
    .filter(([, content]) => normalize(content ?? "") === "")
    .map(([tag]) => `${tag}: missing`);
};

export const checkSocialTags = (document, origin) => {
  const image = readMetaContent(document, "property", "og:image") ?? "";
  return [
    ...findMissingTags(document),
    ...failWhen(readMetaContent(document, "name", "twitter:card") !== "summary_large_image", "twitter:card: must be summary_large_image"),
    ...failWhen(readMetaContent(document, "property", "og:image:width") !== String(SHARE_IMAGE_WIDTH), `og:image:width: must be ${SHARE_IMAGE_WIDTH}`),
    ...failWhen(readMetaContent(document, "property", "og:image:height") !== String(SHARE_IMAGE_HEIGHT), `og:image:height: must be ${SHARE_IMAGE_HEIGHT}`),
    ...failWhen(!image.startsWith(`${origin}/`), "og:image: must be an absolute https URL on the site"),
    ...failWhen(readMetaContent(document, "name", "twitter:image") !== image, "twitter:image: must equal og:image"),
  ];
};

export const checkShareImageFile = (image, origin, siteDir) => {
  if (!image.startsWith(`${origin}/`)) {
    return [];
  }
  const file = join(siteDir, readPathOf(image, origin));
  if (!existsSync(file)) {
    return [`og:image: ${image} has no file in site/`];
  }
  const size = readPngSize(readFileSync(file));
  const isShareSize = size !== null && size.width === SHARE_IMAGE_WIDTH && size.height === SHARE_IMAGE_HEIGHT;
  return failWhen(!isShareSize, `og:image: ${image} is not a ${SHARE_IMAGE_WIDTH}x${SHARE_IMAGE_HEIGHT} PNG`);
};

const parseJsonLdBlocks = (document) => {
  return [...document.querySelectorAll("script[type=\"application/ld+json\"]")].map((script) => {
    try {
      return { value: JSON.parse(script.textContent ?? ""), valid: true };
    } catch {
      return { value: undefined, valid: false };
    }
  });
};

const collectReferences = (value) => {
  // Why: every object with only an "@id" is a reference to a node of the page; a reference with no node is a dangling link for a crawler.
  if (Array.isArray(value)) {
    return value.flatMap(collectReferences);
  }
  if (typeof value !== "object" || value === null) {
    return [];
  }
  const isReference = Object.keys(value).length === 1 && typeof value["@id"] === "string";
  return [...(isReference ? [value["@id"]] : []), ...Object.values(value).flatMap(collectReferences)];
};

const findFaqProblems = (document, faq) => {
  return faq.mainEntity.flatMap((question) => {
    const name = normalize(question.name);
    const details = [...document.querySelectorAll("details")].find((item) => {
      return normalize(item.querySelector("summary")?.textContent ?? "") === name;
    });
    if (details === undefined) {
      return [`json-ld: FAQ question "${name}" is not visible on the page`];
    }
    const answer = normalize(details.querySelector(":scope > div")?.textContent ?? "");
    return failWhen(answer !== normalize(question.acceptedAnswer.text), `json-ld: FAQ answer for "${name}" differs from the page`);
  });
};

export const checkJsonLd = (document) => {
  const blocks = parseJsonLdBlocks(document);
  if (blocks.length === 0) {
    return ["json-ld: no script of type application/ld+json"];
  }
  if (blocks.some((block) => !block.valid)) {
    return ["json-ld: a script is not valid JSON"];
  }
  const nodes = blocks.flatMap((block) => readNodes(block.value));
  const ids = nodes.map((node) => node["@id"]).filter((id) => typeof id === "string");
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  const references = blocks.flatMap((block) => collectReferences(block.value));
  const types = nodes.map((node) => node["@type"]);
  const faq = nodes.find((node) => node["@type"] === "FAQPage");
  return [
    ...duplicates.map((id) => `json-ld: @id ${id} is defined more than once`),
    ...references.filter((reference) => !ids.includes(reference)).map((reference) => `json-ld: the reference ${reference} has no node`),
    ...EXPECTED_JSON_LD_TYPES.filter((type) => !types.includes(type)).map((type) => `json-ld: a ${type} node is missing`),
    ...(faq === undefined ? [] : findFaqProblems(document, faq)),
  ];
};

export const checkLinks = (document) => {
  // Why: a link that opens a new tab without noopener gives the new page a handle on this one.
  return [...document.querySelectorAll("a[target=\"_blank\"]")]
    .filter((link) => !(link.getAttribute("rel") ?? "").split(" ").includes("noopener"))
    .map((link) => `link: ${link.getAttribute("href") ?? ""} opens a tab without rel noopener`);
};

export const checkLocalReferences = (document, siteDir) => {
  const elements = [...document.querySelectorAll("link[href]"), ...document.querySelectorAll("script[src]"), ...document.querySelectorAll("img[src]")];
  return elements
    .map((element) => element.getAttribute("href") ?? element.getAttribute("src") ?? "")
    .filter((reference) => reference.startsWith("/"))
    .filter((reference) => !existsSync(join(siteDir, reference.split(QUERY_OR_FRAGMENT)[0])))
    .map((reference) => `reference: ${reference} has no file in site/`);
};

export const checkMainText = (document) => {
  const length = normalize(document.querySelector("main")?.textContent ?? "").length;
  // Why: the text is read from the static HTML; a crawler that does not run scripts must find the whole page.
  return failWhen(length < MAIN_TEXT_MIN, `main: ${length} characters of text in the static HTML, expected ${MAIN_TEXT_MIN} or more`);
};

export const checkPage = ({ html, origin, siteDir }) => {
  const document = new JSDOM(html).window.document;
  const canonical = document.querySelector("link[rel=\"canonical\"]")?.getAttribute("href") ?? "";
  const image = readMetaContent(document, "property", "og:image") ?? "";
  const problems = [
    ...checkHead(document),
    ...checkCanonical(document, origin),
    ...checkSocialTags(document, origin),
    ...checkShareImageFile(image, origin, siteDir),
    ...checkJsonLd(document),
    ...checkLinks(document),
    ...checkLocalReferences(document, siteDir),
    ...checkMainText(document),
  ];
  return problems.map((problem) => `${canonical}: ${problem}`);
};

const findBlockedAgents = (agents, path) => {
  return agents.filter((agent) => ROBOTS_AGENTS.includes(agent)).map((agent) => `robots: ${agent} is disallowed from ${path}`);
};

// Why: a group is its User-agent lines and the rules after them; a User-agent line after a rule starts the next group.
const ROBOT_FIELD_HANDLERS = {
  "user-agent": (state, value) => ({
    ...state,
    agents: state.readingRules ? [value.toLowerCase()] : [...state.agents, value.toLowerCase()],
    readingRules: false,
  }),
  "disallow": (state, value) => ({
    ...state,
    readingRules: true,
    problems: value === "" ? state.problems : [...state.problems, ...findBlockedAgents(state.agents, value)],
  }),
  "sitemap": (state, value) => ({ ...state, readingRules: true, sitemaps: [...state.sitemaps, value] }),
  "other": (state) => ({ ...state, readingRules: true }),
};

const readRobotsLine = (rawLine) => {
  // Why: a robots.txt line is "field: value", with a comment after "#"; a line without a colon says nothing.
  const line = rawLine.split("#")[0].trim();
  const separator = line.indexOf(":");
  if (separator === -1) {
    return undefined;
  }
  const field = line.slice(0, separator).trim().toLowerCase();
  const fieldName = Object.hasOwn(ROBOT_FIELD_HANDLERS, field) ? field : "other";
  return { fieldName, value: line.slice(separator + 1).trim() };
};

export const checkRobots = (robotsText, origin) => {
  const initial = { agents: [], readingRules: false, sitemaps: [], problems: [] };
  const lines = robotsText.split("\n").map(readRobotsLine).filter((line) => line !== undefined);
  const state = lines.reduce(
    (current, { fieldName, value }) => ROBOT_FIELD_HANDLERS[fieldName](current, value),
    initial,
  );
  const sitemapLine = `${origin}/sitemap.xml`;
  const missing = `robots: the sitemap line ${sitemapLine} is missing`;
  return [...state.problems, ...failWhen(!state.sitemaps.includes(sitemapLine), missing)];
};

export const checkSitemap = (sitemapXml, origin, routes) => {
  // Why: the sitemap lists every page once; a page missing from it is found only through links.
  const locations = [...sitemapXml.matchAll(LOC_PATTERN)].map((match) => match[FIRST_MATCH]);
  const expected = routes.map((route) => `${origin}${route}`);
  const lastmods = [...sitemapXml.matchAll(LASTMOD_PATTERN)].map((match) => match[FIRST_MATCH]);
  return [
    ...failWhen(new Set(locations).size !== locations.length, "sitemap: a page is listed more than once"),
    ...expected.filter((url) => !locations.includes(url)).map((url) => `sitemap: ${url} is missing`),
    ...locations.filter((url) => !expected.includes(url)).map((url) => `sitemap: ${url} is not a page of the site`),
    ...lastmods.filter((date) => !DATE_PATTERN.test(date)).map((date) => `sitemap: lastmod ${date} is not a date`),
  ];
};

export const checkLlms = (llmsText, origin, routes) => {
  const outgoing = [...llmsText.matchAll(LLMS_LINK_PATTERN)].map((match) => match[FIRST_MATCH]);
  const ownLinks = outgoing.filter((url) => url.startsWith(`${origin}/`));
  return [
    ...failWhen(!llmsText.startsWith("# "), "llms.txt: must start with the site name as a heading"),
    ...failWhen(!LLMS_SUMMARY_PATTERN.test(llmsText), "llms.txt: needs a one-line summary as a blockquote"),
    ...ownLinks.filter((url) => !routes.includes(readPathOf(url, origin))).map((url) => `llms.txt: ${url} is not a page of the site`),
  ];
};

export const checkSite = (siteDir = SITE_DIR) => {
  const origin = `https://${readText(siteDir, "CNAME").trim()}`;
  const routes = ["/"];
  const pageProblems = checkPage({ html: readText(siteDir, "index.html"), origin, siteDir });
  // Why: a 404 page is not indexed, so it has no canonical or sitemap entry; it only has to say noindex.
  const hasNotFound = existsSync(join(siteDir, "404.html"));
  const notFoundProblems = failWhen(hasNotFound && !NOINDEX_PATTERN.test(readText(siteDir, "404.html")), "404.html: must be noindex");
  return [
    ...pageProblems,
    ...notFoundProblems,
    ...checkRobots(readText(siteDir, "robots.txt"), origin),
    ...checkSitemap(readText(siteDir, "sitemap.xml"), origin, routes),
    ...checkLlms(readText(siteDir, "llms.txt"), origin, routes),
  ];
};

const isMain = () =>
  process.argv[FIRST_MATCH] !== undefined && import.meta.url === pathToFileURL(process.argv[FIRST_MATCH]).href;

if (isMain()) {
  const problems = checkSite();
  if (problems.length > 0) {
    process.stderr.write(`${problems.join("\n")}\n`);
    process.exit(1);
  }
  process.stdout.write("check-seo: the site passes docs/seo-standards.md.\n");
}
