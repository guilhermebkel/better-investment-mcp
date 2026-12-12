import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";

const SITE_DIR = join(process.cwd(), "site");
const FIRST_MATCH = 1;
const HASH_LENGTH = 1;
const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]:not([tabindex=\"-1\"])";
const HEADING = /^H[1-6]$/u;
const SKIP_LINK_TEXT = /skip/iu;

export const checkSkipLink = (document) => {
  // Why: a keyboard user reaches the skip link before the navigation, so it is the first focusable element and it leads to the main content.
  const first = document.querySelector(FOCUSABLE);
  const isSkipLink = first !== null && first.classList.contains("skip-link") && SKIP_LINK_TEXT.test(first.textContent ?? "");
  if (!isSkipLink) {
    return ["skip link: the first focusable element must be the skip link"];
  }
  const target = (first.getAttribute("href") ?? "").slice(HASH_LENGTH);
  return document.getElementById(target) === null ? [`skip link: #${target} does not exist`] : [];
};

export const checkRegions = (document) => {
  const problems = [];
  if (document.querySelectorAll("main").length !== 1) {
    problems.push("main: expected exactly one main element");
  }
  if (document.querySelector("header") === null) {
    problems.push("header: missing");
  }
  if (document.querySelector("footer") === null) {
    problems.push("footer: missing");
  }
  return problems;
};

export const checkSections = (document) => {
  return [...document.querySelectorAll("section")].flatMap((section) => {
    const labelId = section.getAttribute("aria-labelledby");
    if (labelId === null) {
      return ["section: every section needs aria-labelledby"];
    }
    const heading = document.getElementById(labelId);
    if (heading === null || !HEADING.test(heading.tagName)) {
      return [`section: aria-labelledby ${labelId} must name a heading`];
    }
    return [];
  });
};

export const checkImages = (document) => {
  return [...document.querySelectorAll("img")]
    .filter((image) => !image.hasAttribute("alt"))
    .map((image) => `img: ${image.getAttribute("src") ?? "(no src)"} has no alt`);
};

export const checkFragments = (document) => {
  return [...document.querySelectorAll("a[href^=\"#\"]")]
    .map((link) => (link.getAttribute("href") ?? "").slice(HASH_LENGTH))
    .filter((target) => target !== "" && document.getElementById(target) === null)
    .map((target) => `link: #${target} does not exist`);
};

export const checkLandmarks = (html) => {
  const document = new JSDOM(html).window.document;
  return [
    ...checkSkipLink(document),
    ...checkRegions(document),
    ...checkSections(document),
    ...checkImages(document),
    ...checkFragments(document),
  ];
};

const isMain = () =>
  process.argv[FIRST_MATCH] !== undefined && import.meta.url === pathToFileURL(process.argv[FIRST_MATCH]).href;

if (isMain()) {
  const html = readFileSync(join(SITE_DIR, "index.html"), "utf8");
  const problems = checkLandmarks(html);
  if (problems.length > 0) {
    process.stderr.write(`${problems.join("\n")}\n`);
    process.exit(1);
  }
  process.stdout.write("check-landmarks: the page has its skip link, regions and labelled sections.\n");
}
