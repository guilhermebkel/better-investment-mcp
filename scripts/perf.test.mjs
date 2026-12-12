import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findBudgetFailures, findMedian, readMedianResult, resolveSiteFile } from "./perf.mjs";

const PASSING_SCORES = { "performance": 0.95, "accessibility": 1, "best-practices": 1, "seo": 1 };
const PASSING_TIMINGS = { "largest-contentful-paint": 900, "cumulative-layout-shift": 0.001, "total-blocking-time": 50 };

describe("findMedian()", () => {
  it("takes the middle value of an odd count", () => {
    expect(findMedian([0.9, 0.5, 0.7])).toBe(0.7);
  });

  it("takes the mean of the two middle values of an even count", () => {
    expect(findMedian([1, 2, 3, 4])).toBe(2.5);
  });
});

describe("readMedianResult()", () => {
  it("takes the median of each score and each timing across runs", () => {
    const results = [
      { scores: PASSING_SCORES, timings: { ...PASSING_TIMINGS, "total-blocking-time": 10 } },
      { scores: { ...PASSING_SCORES, performance: 0.8 }, timings: { ...PASSING_TIMINGS, "total-blocking-time": 30 } },
      { scores: { ...PASSING_SCORES, performance: 0.99 }, timings: { ...PASSING_TIMINGS, "total-blocking-time": 20 } },
    ];
    const median = readMedianResult(results);
    expect(median.scores.performance).toBe(0.95);
    expect(median.timings["total-blocking-time"]).toBe(20);
  });
});

describe("findBudgetFailures()", () => {
  it("reports nothing when every score and mobile timing is within budget", () => {
    expect(findBudgetFailures({ route: "/", profile: "mobile", scores: PASSING_SCORES, timings: PASSING_TIMINGS })).toStrictEqual([]);
  });

  it("reports a score below its budget", () => {
    const scores = { ...PASSING_SCORES, seo: 0.9 };
    expect(findBudgetFailures({ route: "/", profile: "desktop", timings: PASSING_TIMINGS, scores })).toStrictEqual([
      "/ (desktop) seo 0.9 < 0.95",
    ]);
  });

  it("reports a mobile timing above its budget", () => {
    const timings = { ...PASSING_TIMINGS, "largest-contentful-paint": 2500 };
    expect(findBudgetFailures({ route: "/", profile: "mobile", scores: PASSING_SCORES, timings })).toStrictEqual([
      "/ (mobile) largest-contentful-paint 2500 > 2000",
    ]);
  });

  it("does not read the timing budgets on the desktop profile", () => {
    const timings = { ...PASSING_TIMINGS, "total-blocking-time": 900 };
    expect(findBudgetFailures({ route: "/", profile: "desktop", scores: PASSING_SCORES, timings })).toStrictEqual([]);
  });
});

describe("resolveSiteFile()", () => {
  it("maps the root to the home page of site/", () => {
    const expected = join(process.cwd(), "site", "index.html");
    expect(resolveSiteFile("/")).toBe(expected);
  });

  it("refuses a path that leaves site/", () => {
    expect(resolveSiteFile("/../package.json")).toBeUndefined();
  });

  it("returns undefined for a file that does not exist", () => {
    expect(resolveSiteFile("/missing.css")).toBeUndefined();
  });
});
