import { describe, expect, it } from "vitest";
import {
  collectInlineCss,
  collectInlineJs,
  findExternalAssets,
  findFontProblems,
  findOverBudget,
  convertKibToBytes,
} from "./check-budgets.mjs";

const GOOD_FONT = `@font-face { font-family: "Geist"; font-weight: 400; font-display: swap; src: url("/fonts/geist.woff2") format("woff2"); unicode-range: U+0000-00FF; }`;

const replaceInFont = (from, to) => GOOD_FONT.replace(from, to);

describe("findFontProblems()", () => {
  it("passes a face that is woff2 first, a subset and swaps the text", () => {
    expect(findFontProblems(GOOD_FONT)).toStrictEqual([]);
  });

  it("fails a face whose first format is not woff2", () => {
    const css = GOOD_FONT.replace("url(\"/fonts/geist.woff2\") format(\"woff2\")", "url(\"/fonts/geist.woff\") format(\"woff\")");
    expect(findFontProblems(css)).toStrictEqual([
      "font: first format is not woff2: /fonts/geist.woff",
    ]);
  });

  it("fails a face with no unicode-range", () => {
    const css = replaceInFont("unicode-range: U+0000-00FF;", "");
    expect(findFontProblems(css)).toStrictEqual([
      "font: no unicode-range (not a subset): /fonts/geist.woff2",
    ]);
  });

  it("fails a face with no font-display", () => {
    const css = replaceInFont("font-display: swap;", "");
    expect(findFontProblems(css)).toStrictEqual([
      "font: no font-display swap or optional: /fonts/geist.woff2",
    ]);
  });
});

describe("findOverBudget()", () => {
  it("passes a size at the budget and fails one above it", () => {
    const atBudget = convertKibToBytes(6.5);
    expect(findOverBudget({ name: "css", bytes: atBudget, budgetKib: 6.5 })).toStrictEqual([]);
    const over = convertKibToBytes(6.5) + 1;
    expect(findOverBudget({ name: "css", bytes: over, budgetKib: 6.5 })).toStrictEqual([
      `css: ${over} bytes > ${convertKibToBytes(6.5)} (budget 6.5 KiB)`,
    ]);
  });
});

describe("collectInlineCss() and collectInlineJs()", () => {
  const HTML = `<style>p { color: red; }</style><script type="application/ld+json">{"@type":"WebSite"}</script><script>run();</script>`;

  it("collects the style blocks as CSS", () => {
    expect(collectInlineCss(HTML)).toBe("p { color: red; }");
  });

  it("collects the script that runs and leaves the JSON-LD out", () => {
    expect(collectInlineJs(HTML)).toBe("run();");
  });
});

describe("findExternalAssets()", () => {
  it("reports a font request to Google Fonts", () => {
    expect(findExternalAssets("<link href=\"https://fonts.googleapis.com/css2?family=Geist\" rel=\"stylesheet\">")).toStrictEqual([
      "external font: https://fonts.googleapis.com/css2?family=Geist",
    ]);
  });

  it("reports nothing for a self-hosted font", () => {
    expect(findExternalAssets("<link rel=\"preload\" href=\"/fonts/geist.woff2\">")).toStrictEqual([]);
  });
});
