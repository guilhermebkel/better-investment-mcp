# The landing page has a performance step and SEO and GEO checks in CI

Date: 2026-12-12.

Status: accepted; implemented with this decision.

The landing page in `site/` had no performance measurement in CI, no check of its metadata, structure or JSON-LD, and loaded its fonts from Google Fonts. Its sitemap lists one page and its robots file had no check.

## Decision

- The `perf` job of `ci.yml` runs `pnpm check:budgets` and `pnpm perf`. `perf` serves `site/` with a small static server on port 3112, runs Lighthouse with the Chrome of the runner, and fails below the score and mobile timing budgets of `docs/seo-standards.md`.
- The `quality` job runs `pnpm check:seo`, `pnpm check:landmarks` and `pnpm check:budgets`. They read `site/` directly, with no build. `pnpm check` runs the same commands.
- The fonts are self-hosted in `site/fonts/` (latin subset woff2 from the `@fontsource` packages, under the OFL). Google Fonts is no longer requested.
- The page keeps one FAQ in JSON-LD, and each question and answer must be visible on the page word for word, because `check:seo` compares them.
- `robots.txt` allows every crawler, search and AI alike, and names every agent in its own group.

## Consequences

- A change to `site/` that breaks a budget, a score or a rule fails CI; the budgets are raised only with a reason in the PR.
- The fonts are published with the site at the next release, as every file of `site/`.
- The checks run on the HTML as the browser gets it without scripts. A rule that needs a person (the copy of `llms.txt`, the citable text) stays a review item.
- `jsdom` and `lighthouse` are development dependencies; the package at runtime keeps none.

## Alternatives

- Playwright's Chromium for Lighthouse: a second browser to install in CI. The runner's Chrome is enough, and `CHROME_PATH` overrides it.
- Serving `site/` with the `serve` package: another development dependency for a static folder that a 30-line server serves.
- A third-party SEO service: the checks are about this repository's files, so they run without a network.
- Allowing the training crawlers only in a comment: the robots file names each agent, so the decision is visible and checked.

## Sources

- Google, "AI features and your website", Search Central, updated 2026-07-10: https://developers.google.com/search/docs/fundamentals/ai-optimization-guide
- OpenAI, "Overview of OpenAI crawlers": https://platform.openai.com/docs/bots
- Google, "Google's crawlers and fetchers": https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers
- Anthropic, "Does Anthropic crawl data from the web, and how can site owners block the crawler?": https://support.anthropic.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler
