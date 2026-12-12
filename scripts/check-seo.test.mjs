import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkLlms,
  checkPage,
  checkRobots,
  checkSitemap,
  readPngSize,
} from "./check-seo.mjs";

const ORIGIN = "https://better-investment-mcp.guilherr.me";
const SITE_DIR = join(process.cwd(), "site");
const LONG_TEXT = "The server answers one read-only SQL query over a local cache of Brazilian market data. ".repeat(14);
const GOOD = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>better-investment-mcp: one SQL tool for Brazilian data</title>
<meta name="description" content="Open-source MCP server that gives an AI agent Brazilian prices, dividends and filings through one read-only SQL tool.">
<link rel="canonical" href="${ORIGIN}/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="better-investment-mcp">
<meta property="og:url" content="${ORIGIN}/">
<meta property="og:title" content="better-investment-mcp">
<meta property="og:description" content="One read-only SQL tool for Brazilian market data.">
<meta property="og:image" content="${ORIGIN}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="better-investment-mcp card">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="better-investment-mcp">
<meta name="twitter:description" content="One read-only SQL tool for Brazilian market data.">
<meta name="twitter:image" content="${ORIGIN}/og.png">
<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[
 {"@type":"WebSite","@id":"${ORIGIN}/#website","url":"${ORIGIN}/","publisher":{"@id":"${ORIGIN}/#person"}},
 {"@type":"Person","@id":"${ORIGIN}/#person","name":"Author"},
 {"@type":"SoftwareApplication","@id":"${ORIGIN}/#app","author":{"@id":"${ORIGIN}/#person"}},
 {"@type":"WebPage","@id":"${ORIGIN}/#webpage","isPartOf":{"@id":"${ORIGIN}/#website"},"about":{"@id":"${ORIGIN}/#app"}},
 {"@type":"FAQPage","@id":"${ORIGIN}/#faq","mainEntity":[{"@type":"Question","name":"Does it tell me what to buy?","acceptedAnswer":{"@type":"Answer","text":"No. It describes the data."}}]}
]}
</script>
</head>
<body>
<a class="skip-link" href="#top">Skip to content</a>
<main id="top">
<h1>One SQL tool</h1>
<p>${LONG_TEXT}</p>
<details><summary>Does it tell me what to buy?</summary><div>No. It describes the data.</div></details>
<a href="https://github.com/guilhermebkel/better-investment-mcp" target="_blank" rel="noopener">GitHub</a>
</main>
</body>
</html>`;

const checkGood = (html) => checkPage({ html, origin: ORIGIN, siteDir: SITE_DIR });

const verify = (from, to) => {
  const html = GOOD.replace(from, to);
  return checkGood(html).join("\n");
};

describe("checkPage()", () => {
  it("passes a page that follows every rule", () => {
    expect(checkGood(GOOD)).toStrictEqual([]);
  });

  it("fails a page with two h1 elements", () => {
    expect(verify("<h1>One SQL tool</h1>", "<h1>One</h1><h1>Two</h1>")).toContain(`${ORIGIN}/: h1: 2 found, expected one`);
  });

  it("fails a title outside 10 to 65 characters", () => {
    expect(verify(/<title>.*<\/title>/u, "<title>Short</title>")).toContain("title: 5 characters");
  });

  it("fails a description outside 70 to 175 characters", () => {
    expect(verify(/<meta name="description" content="[^"]*">/u, "<meta name=\"description\" content=\"Too short.\">")).toContain(
      "description: 10 characters",
    );
  });

  it("fails a page without a language", () => {
    expect(verify("<html lang=\"en\">", "<html>")).toContain(`${ORIGIN}/: html lang: missing`);
  });

  it("fails a page marked noindex", () => {
    expect(verify("<head>", "<head>\n<meta name=\"robots\" content=\"noindex\">")).toContain("noindex is not allowed");
  });

  it("fails an og:url that differs from the canonical", () => {
    expect(verify(`<meta property="og:url" content="${ORIGIN}/">`, `<meta property="og:url" content="${ORIGIN}/other">`)).toContain(
      `${ORIGIN}/: og:url: must equal the canonical URL`,
    );
  });

  it("fails a page without og:image:alt", () => {
    expect(verify(/<meta property="og:image:alt"[^>]*>/u, "")).toContain("og:image:alt: missing");
  });

  it("fails a share image that is not 1200 by 630", () => {
    expect(verify(/\/og\.png/gu, "/icon-192.png")).toContain("is not a 1200x630 PNG");
  });

  it("fails a card that is not summary_large_image", () => {
    expect(verify("summary_large_image", "summary")).toContain("twitter:card: must be summary_large_image");
  });

  it("fails JSON-LD that is not valid JSON", () => {
    expect(verify("\"name\":\"Author\"", "\"name\":\"Author\"]")).toContain("a script is not valid JSON");
  });

  it("fails two nodes with the same @id", () => {
    expect(verify(`"@id":"${ORIGIN}/#app"`, `"@id":"${ORIGIN}/#website"`)).toContain(`@id ${ORIGIN}/#website is defined more than once`);
  });

  it("fails a reference to a node that does not exist", () => {
    const from = `"@type":"Person","@id":"${ORIGIN}/#person"`;
    const to = `"@type":"Person","@id":"${ORIGIN}/#author"`;
    expect(verify(from, to)).toContain(`the reference ${ORIGIN}/#person has no node`);
  });

  it("fails a page without a SoftwareApplication node", () => {
    expect(verify("\"@type\":\"SoftwareApplication\"", "\"@type\":\"Thing\"")).toContain("a SoftwareApplication node is missing");
  });

  it("fails a FAQ answer in JSON-LD that the page does not show", () => {
    expect(verify("No. It describes the data.</div>", "Yes.</div>")).toContain("FAQ answer for \"Does it tell me what to buy?\" differs");
  });

  it("fails a FAQ question that is not visible on the page", () => {
    expect(verify("<summary>Does it tell me what to buy?</summary>", "<summary>Other</summary>")).toContain(
      "FAQ question \"Does it tell me what to buy?\" is not visible",
    );
  });

  it("fails a new tab without rel noopener", () => {
    expect(verify("target=\"_blank\" rel=\"noopener\"", "target=\"_blank\"")).toContain("opens a tab without rel noopener");
  });

  it("fails a local file that is not in site/", () => {
    expect(verify("<main", "<link rel=\"stylesheet\" href=\"/missing.css\">\n<main")).toContain("/missing.css has no file in site/");
  });

  it("fails a main with too little text in the static HTML", () => {
    expect(verify(LONG_TEXT, "Short.")).toContain("main: 81 characters of text in the static HTML");
  });
});

describe("readPngSize()", () => {
  it("reads the width and height of a PNG from its header", () => {
    const header = Buffer.alloc(24);
    header.write("89504e470d0a1a0a", 0, "hex");
    header.writeUInt32BE(1200, 16);
    header.writeUInt32BE(630, 20);
    expect(readPngSize(header)).toStrictEqual({ width: 1200, height: 630 });
  });

  it("returns null for a file that is not a PNG", () => {
    const gif = Buffer.from("GIF89a");
    expect(readPngSize(gif)).toBeNull();
  });
});

describe("checkRobots()", () => {
  it("passes a file that allows every crawler and names the sitemap", () => {
    expect(checkRobots(`User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`, ORIGIN)).toStrictEqual([]);
  });

  it("fails a file that disallows an AI crawler", () => {
    expect(checkRobots(`User-agent: GPTBot\nDisallow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`, ORIGIN)).toStrictEqual([
      "robots: gptbot is disallowed from /",
    ]);
  });

  it("fails a file that disallows every crawler", () => {
    expect(checkRobots(`User-agent: *\nDisallow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`, ORIGIN)).toStrictEqual(["robots: * is disallowed from /"]);
  });

  it("allows an empty Disallow and fails a file without the sitemap line", () => {
    expect(checkRobots("User-agent: *\nDisallow:\n", ORIGIN)).toStrictEqual([`robots: the sitemap line ${ORIGIN}/sitemap.xml is missing`]);
  });
});

describe("checkSitemap()", () => {
  const ENTRY = `<url><loc>${ORIGIN}/</loc><lastmod>2026-12-12</lastmod></url>`;

  it("passes a sitemap that lists each page once", () => {
    const problems = checkSitemap(`<urlset>${ENTRY}</urlset>`, ORIGIN, ["/"]);
    expect(problems).toStrictEqual([]);
  });

  it("fails a page that is not listed", () => {
    const problems = checkSitemap("<urlset></urlset>", ORIGIN, ["/"]);
    expect(problems).toStrictEqual([`sitemap: ${ORIGIN}/ is missing`]);
  });

  it("fails a page listed twice and an address that is not a page", () => {
    const problems = checkSitemap(`<urlset>${ENTRY}${ENTRY}<url><loc>${ORIGIN}/gone</loc></url></urlset>`, ORIGIN, ["/"]);
    expect(problems).toStrictEqual([
      "sitemap: a page is listed more than once",
      `sitemap: ${ORIGIN}/gone is not a page of the site`,
    ]);
  });

  it("fails a lastmod that is not a date", () => {
    const problems = checkSitemap(`<urlset><url><loc>${ORIGIN}/</loc><lastmod>12/12/2026</lastmod></url></urlset>`, ORIGIN, ["/"]);
    expect(problems).toStrictEqual([
      "sitemap: lastmod 12/12/2026 is not a date",
    ]);
  });
});

describe("checkLlms()", () => {
  const GOOD_LLMS = `# better-investment-mcp\n\n> One line that says what the site is.\n\n- [Repository](https://github.com/guilhermebkel/better-investment-mcp)\n- [Home](${ORIGIN}/)\n`;

  it("passes a file whose site links are pages of the site", () => {
    const problems = checkLlms(GOOD_LLMS, ORIGIN, ["/"]);
    expect(problems).toStrictEqual([]);
  });

  it("fails a link to a page of the site that does not exist", () => {
    const problems = checkLlms(`${GOOD_LLMS}- [Gone](${ORIGIN}/docs)\n`, ORIGIN, ["/"]);
    expect(problems).toStrictEqual([`llms.txt: ${ORIGIN}/docs is not a page of the site`]);
  });

  it("fails a file without a summary", () => {
    const problems = checkLlms("# Name\n\nNo summary here.\n", ORIGIN, ["/"]);
    expect(problems).toStrictEqual(["llms.txt: needs a one-line summary as a blockquote"]);
  });
});
