import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SITE_HTML = readFileSync("site/index.html", "utf8");
const NUMBER_WORD_TO_COUNT = {
  Six: 6,
  Nine: 9,
  Twelve: 12,
  Fifteen: 15,
};

const sourcesSection = SITE_HTML.slice(SITE_HTML.indexOf("id=\"sources\""), SITE_HTML.indexOf("id=\"how\""));
const rows = [...sourcesSection.matchAll(/<div class="irow">([\s\S]*?)<\/div>\s*(?=<div class="irow">|<\/div>)/g)].map((match) => match[1] ?? "");

describe("site sources section", () => {
  it("states in its title the number of rows it lists", () => {
    const heading = /<h2 data-reveal>(\w+) kinds of data/.exec(sourcesSection)?.[1] ?? "";

    expect(rows).toHaveLength(NUMBER_WORD_TO_COUNT[heading]);
  });

  it("numbers the rows 01 to the last one, in order", () => {
    const numbers = rows.map((row) => /<span class="irow__n">(\d+)<\/span>/.exec(row)?.[1]);

    expect(numbers).toStrictEqual(rows.map((_row, index) => String(index + 1).padStart(2, "0")));
  });

  it("gives every row a heading, a source, a description and a chip", () => {
    for (const row of rows) {
      expect(row).toMatch(/<h3>[^<]+<\/h3>/);
      expect(row).toMatch(/<span class="irow__src">[^<]+<\/span>/);
      expect(row).toMatch(/<p>[\s\S]+?<\/p>/);
      expect(row).toMatch(/<span class="chip">[^<]+<\/span>/);
    }
  });
});
