import { describe, expect, it } from "vitest";
import { checkLandmarks } from "./check-landmarks.mjs";

const GOOD = `<!doctype html><html lang="en"><body>
<a class="skip-link" href="#top">Skip to content</a>
<header><nav><a href="#rules">Rules</a></nav></header>
<main id="top">
<section id="rules" aria-labelledby="rules-title"><h2 id="rules-title">Rules</h2><img src="/og.png" alt="card"></section>
</main>
<footer></footer>
</body></html>`;

const verify = (from, to) => {
  const html = GOOD.replace(from, to);
  return checkLandmarks(html);
};

describe("checkLandmarks()", () => {
  it("passes a page with a skip link, one main, labelled sections and resolved fragments", () => {
    expect(checkLandmarks(GOOD)).toStrictEqual([]);
  });

  it("fails a page whose first focusable element is not the skip link", () => {
    const html = GOOD.replace("<a class=\"skip-link\" href=\"#top\">Skip to content</a>", "").replace("<header>", "<header><a href=\"#top\">Top</a>");
    expect(checkLandmarks(html)).toContain("skip link: the first focusable element must be the skip link");
  });

  it("fails a skip link that leads to an id that does not exist", () => {
    expect(verify("href=\"#top\">Skip", "href=\"#nowhere\">Skip")).toContain("skip link: #nowhere does not exist");
  });

  it("fails a page with two main elements", () => {
    expect(verify("</main>", "</main><main></main>")).toContain("main: expected exactly one main element");
  });

  it("fails a section without aria-labelledby", () => {
    expect(verify(" aria-labelledby=\"rules-title\"", "")).toContain("section: every section needs aria-labelledby");
  });

  it("fails a section whose label is not a heading", () => {
    const html = GOOD.replace("<h2 id=\"rules-title\">", "<p id=\"rules-title\">").replace("</h2>", "</p>");
    expect(checkLandmarks(html)).toContain("section: aria-labelledby rules-title must name a heading");
  });

  it("fails an image without alt", () => {
    expect(verify(" alt=\"card\"", "")).toContain("img: /og.png has no alt");
  });

  it("fails an in-page link to an id that does not exist", () => {
    expect(verify("href=\"#rules\"", "href=\"#faq\"")).toContain("link: #faq does not exist");
  });
});
