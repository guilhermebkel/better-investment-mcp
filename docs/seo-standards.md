# SEO and GEO standards for the landing page

What the landing page in `site/` has, and what enforces it. The page is one static HTML file (`site/index.html`) with its CSS and script inline. `pnpm check:seo`, `pnpm check:landmarks` and `pnpm check:budgets` read `site/` directly, without a build, and `pnpm perf` serves it and runs Lighthouse. All four run in `pnpm check` and in the CI jobs `quality` and `perf`. A rule marked **(review)** has no check; a person looks at it when the page changes.

## Every page

- **One `h1`, one `title` of 10 to 65 characters, one `meta description` of 70 to 175 characters, `html lang` set.** Enforced by `check:seo`.
- **One canonical link, absolute, on `https://better-investment-mcp.guilherr.me`, equal to `og:url`.** Enforced by `check:seo`. The domain is the one in `site/CNAME`.
- **No `noindex`.** Enforced by `check:seo`.
- **Open Graph and Twitter tags** (`og:title`, `og:description`, `og:url`, `og:type`, `og:site_name`, `og:image`, `og:image:width`, `og:image:height`, `og:image:alt`, `twitter:card` as `summary_large_image`, `twitter:title`, `twitter:description`, `twitter:image`). Enforced by `check:seo`.
- **A share image** (`site/og.png`) that is an absolute URL on the site and a PNG of 1200×630, read from its header. Enforced by `check:seo`.
- **The text is in the static HTML.** `check:seo` requires at least 1000 characters in `<main>` without running any script. Enforced by `check:seo`.
- **Local files exist.** Every `link`, `script` and `img` path that starts with `/` is a file of `site/`. Enforced by `check:seo`.
- **Links that open a new tab carry `rel="noopener"`.** Enforced by `check:seo`.
- **A skip link is the first focusable element** and leads to an id that exists; **one `main`**, a `header` and a `footer`; **each section has `aria-labelledby`** naming a heading; **each image has `alt`**; **each in-page link resolves.** Enforced by `check:landmarks`.

## Structured data and GEO

- **JSON-LD** with a `WebSite`, a `Person` (the author), a `SoftwareApplication`, a `WebPage` and a `FAQPage`. Every `@id` is defined once, and every `{"@id": …}` reference points to a node of the page. Enforced by `check:seo`.
- **FAQ**: each question in the JSON-LD is a `summary` of the page and its answer is the text under it, word for word. Enforced by `check:seo`.
- **Dates**: the visible "page updated" date, the `dateModified` values and the sitemap `lastmod` are the same day when the page changes. The release script (`scripts/site-version.mjs`) sets the version, the date and the first `dateModified`. **(review)** for the others.
- **Citable text**: short sentences that stand alone, with the numbers, names and units a reader can check (the sources list, the tools, the limits). **(review)**.
- **`llms.txt`** starts with the name as a heading, has a one-line summary in a blockquote, and every link to this site points to a page that exists. It repeats what `site/index.html` says; the two change together. Enforced by `check:seo` for its shape and links; the content is **(review)**.
- **Do not** write text only for AI, a second version of the page for a crawler, or a hidden block for a model. Add no markup "for AI" without a source for it.

## Crawlers

`site/robots.txt` allows every crawler, search and AI alike, on purpose: it has one group for each agent below with `Allow: /`, and it names the sitemap. `check:seo` fails if any of them, or `*`, is disallowed from a path, and if the sitemap line is missing.

| Agent | Company | Used for |
| --- | --- | --- |
| Googlebot, Google-Extended | Google | Search; Gemini training (does not affect Search) |
| Bingbot | Microsoft | Search |
| OAI-SearchBot, ChatGPT-User, GPTBot | OpenAI | ChatGPT search; fetches a user asks for; training |
| Claude-SearchBot, Claude-User, ClaudeBot | Anthropic | Search; fetches a user asks for; training |
| PerplexityBot, Perplexity-User | Perplexity | Search; fetches a user asks for |
| Applebot, Applebot-Extended | Apple | Search; control of training use |
| CCBot | Common Crawl | Public dataset |

Blocking a training crawler does not remove a page from its search product, so the two are separate decisions, and the owner decided to allow both.

## Performance and budgets

- **Lighthouse** (`pnpm perf`, `scripts/perf.mjs`) runs the mobile and the desktop profile three times each and checks the median. It fails below: performance 0.9, accessibility 1, best-practices 0.95, SEO 0.95. On mobile it also fails above: LCP 2000 ms, CLS 0.02, TBT 300 ms. The score budgets are not lowered; a page that misses one is fixed.
- The third-party tag loader of the owner (`static.guilherr.me`) is blocked in the Lighthouse run, as on the other sites.
- **Weight budgets** (`pnpm check:budgets`), gzip except fonts, which are the files as they are:

| Part | Budget | Measured at the last change |
| --- | --- | --- |
| HTML markup, without style and script | 10 KiB | 8.5 KiB |
| Inline CSS | 6.5 KiB | 5.6 KiB |
| Inline script that runs (JSON-LD excluded) | 1.5 KiB | 1.2 KiB |
| Images in `site/` | 256 KiB | 245.9 KiB |
| Fonts in `site/fonts/` | 64 KiB | 58.2 KiB |

A raise needs a line in the PR that says why the page grew.

- **Fonts are self-hosted** in `site/fonts/` (Geist and Geist Mono, latin subset, woff2, `font-display: swap`, the body face preloaded). `check:budgets` fails when a face does not start with woff2, has no `unicode-range` or no `font-display`, when a preload has no file, or when a font is requested from Google Fonts. The license is `site/fonts/OFL.txt`.

## Site files

- **`CNAME`** holds the domain. The release publishes the whole `site/` folder to GitHub Pages (`pages` job of `release.yml`), so every file here is published at the next release; a push alone publishes nothing.
- **`sitemap.xml`** lists each page once, with `lastmod`. Enforced by `check:seo`.
- **`site.webmanifest`**, the icons and the apple touch icon are linked from the head. **(review)** for their content.
- **`404.html`**, if added, must be `noindex`. Enforced by `check:seo`.

## Sources

The sources of the crawler and the search rules are the pages named in `docs/adr/0057-landing-page-performance-and-seo-checks.md` ("Sources"): Google's guide on AI features and its crawler list, OpenAI's crawler list, and Anthropic's note on its crawler.
