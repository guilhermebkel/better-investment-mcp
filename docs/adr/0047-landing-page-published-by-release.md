# The landing page is published by the release workflow

Date: 2026-12-02.

Status: accepted; implemented with this decision.

The landing page in `site/` used to have its own workflow, `pages.yml`, which ran on every push to `main` that touched `site/`, and the release started it again with `gh workflow run`. The page shows the version and the date of the release, so two workflows had to agree on what the page said.

## Decision

- The `pages` job of `.github/workflows/release.yml` publishes `site/` to GitHub Pages. It runs after the `release` job and checks out the tag of the release (`v<version>`), so the page is the one the tag carries.
- `pages.yml` is removed. A push that only changes `site/` does not publish the page.
- `bump: none` publishes the site as the existing tag has it. It does not pick up commits made after the tag.

## Consequences

- A change to `site/` goes live only with a release, so a site-only change needs a version bump to go live.
- One workflow decides what the page says and when it is published; a push cannot publish a page that the version does not match.
- The `release` job no longer needs `actions: write`, which only the workflow dispatch of `pages.yml` used.

## Alternatives

- Keep `pages.yml` on push: the page could be live without a release, but with a stale version or an unreleased one.
- Check out `main` in the `pages` job: the page would show commits that no tag has.
