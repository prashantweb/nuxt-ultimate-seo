# Changelog

## 0.7.3 (2026-12-24)

First release on npm. The guides use the short commands. Nothing else changed.

## 0.7.2 (2026-12-24)

First public release.

New
- Guides, a page for every rule, and a demo site (`pnpm demo`).

Fixed
- When a sitemap left pages out, `report`, `probe`, `ci` and `compare` read only the listed ones. Linked pages are now read too, and the gap is reported (`sitemap-incomplete`).

Changed
- Nuxt is an optional peer, so the commands can run on any site without installing Nuxt.

## 0.7.1 (2026-12-24)

Fixed
- Mail addresses that Cloudflare hides were reported as broken links. Found by the first report on a live site.

## 0.7.0 (2026-12-24)

New
- `report`: tests a site against every written rule we can check, names the source, and says what was not tested.
- `compare`: shows what a new version would change for search before it goes live.
- `crawlers`: asks for pages as Google, Bing, Pinterest and AI search bots.
- Checks for snippet limits, Google Discover images, site icons, link places, link words, alt text, broken and heavy images, affiliate links, visible authors, dates and ratings, near-identical pages, sitemap dates, mixed content, pages wider than a phone, jumping layouts and trapped back buttons.
- Rules that are also in `seo.redirects` of Nuxt SEO are reported.
- A test site with 61 planted faults (`pnpm benchmark`).

Fixed
- Pages behind a redirect in the sitemap were not read.
- Titles such as "How to fix a 404" were taken for missing pages.
- `audit` did not report links to pages that were not built.

## 0.6.0 (2026-12-24)
- Development panel, sites under a path, 5,000-page sites, moved project folders.

## 0.5.0 (2026-12-24)
- `ci`, `leaks`, `hydrated`, `search-console` and `mcp`.

## 0.4.0 (2026-12-24)
- Pinterest checks, board feeds and upload files.
