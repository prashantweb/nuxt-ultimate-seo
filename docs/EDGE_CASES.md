# Edge cases

## Phase 2: built and tested

| # | Case | Test file |
|---|---|---|
| 1 | Loops: A > B > A, self (slash, encoding, query), through a section, ever-growing section | unit/redirects |
| 2 | Chains: permanent ones shortened, temporary ones reported | unit/redirects |
| 3 | Patterns that could hang the server | unit/redirects |
| 4 | Open redirects: `//evil.com`, backslashes, encoded slashes, look-alike hosts, line breaks | unit/redirects, unit/data, e2e/node |
| 5 | Query strings kept, dropped, merged; captured text cannot add parameters | unit/redirects |
| 6 | Both slash forms load | unit/probe, e2e/node, e2e/cloudflare |
| 7 | Unicode, malformed and double encoding | unit/redirects |
| 8 | Tracking parameters in canonicals | unit/audit, unit/probe |
| 9 | Redirect also exists as a page | unit/redirects |
| 10 | Prerendered page on Cloudflare bounces to the slash form | e2e/cloudflare |
| 11 | Googlebot caught by `*` or an AI-bot rule; scripts blocked; staging allowed | unit/robots, e2e/node, e2e/nuxt-seo |
| 12 | 404 flood, scanner traffic, long paths, several servers | unit/data, e2e/node |
| 13 | Two documents swap addresses | unit/data |
| 14 | First deployment; Nuxt Content cache present but module cache missing | unit/data, e2e/node |
| 15 | Soft 404s | unit/audit, unit/probe |
| 16 | Cloudflare rule order, limits, base URL, self-collapsing sections | unit/redirects |
| 17 | `max-image-preview:none` is not noindex; headers for other crawlers | unit/audit |
| 18 | POST requests are not turned into GET | e2e/node |
| 19 | Yoast and Rank Math CSV quirks; formulas in exports | unit/data |

## Phase 3: built and tested

| # | Case | Test file |
|---|---|---|
| 20 | Schema: broken references, circles, one id for two things, very deep input, odd values | unit/schema |
| 21 | Retired Google types reported as information only | unit/schema |
| 22 | Auto-linker skips headings, links, code, buttons and components; whole words in any script | unit/autolink, e2e/content |
| 23 | Changed auto-link rules reach pages already cached | e2e/content |
| 24 | Text split at entities (`don&rsquo;t`), unclosed tags, pages without `<main>` | unit/content |
| 25 | Hindi and Japanese text, invalid language codes | unit/content |
| 26 | Keyphrase stuffing; empty and very short pages | unit/content |
| 27 | Link circles, menu-only links, nofollow, 400-page site | unit/content |
| 28 | WordPress: cut-off file, path tricks in slugs, entity bombs, serialized PHP, duplicate addresses | unit/wordpress |
| 29 | WordPress: scripts, unsafe links and `{{ }}` in posts; front matter cannot be broken | unit/wordpress, e2e/content |
| 30 | Existing files are never replaced by accident | e2e/content |

## Pinterest: built and tested

| # | Case | Test file |
|---|---|---|
| 31 | One image per feed item; text escaped; emoji not cut in half | unit/pinterest |
| 32 | Renamed page keeps its feed id; future pages wait; old ones stay out | unit/pinterest, e2e/pinterest |
| 33 | A Pin goes out once: by feed, by file, or already pinned by hand | unit/pinterest, e2e/pinterest |
| 34 | Image type and size read from the file itself, sideways photos included | unit/pinterest |
| 35 | Exported page renamed without a redirect stops the build | e2e/pinterest |

## Phase 4: built and tested

| # | Case | Test file |
|---|---|---|
| 36 | New error on a page that already has a known one | unit/phase4 |
| 37 | Changed counts, new wording in a new release | unit/phase4 |
| 38 | Unfinished check is never accepted as known | unit/phase4, e2e/phase4 |
| 39 | Draft in Nuxt Content's data file, HTML, JSON or a feed; escaped text; similar addresses | unit/phase4, e2e/phase4 |
| 40 | Data file that unpacks to a huge size, or is not one | unit/phase4 (odd file), cap in code |
| 41 | Values that change on every visit are ignored when comparing with a browser | unit/phase4 |
| 42 | JavaScript that changes the canonical address late | e2e/phase4 |
| 43 | MCP: other hosts, odd paths, unknown tools, broken input, redirects leaving the site, both protocol versions | unit/phase4, e2e/phase4 |
| 44 | Page 2 of a list names page 1 as canonical | unit/phase4 |
| 45 | No sitemap: links are followed instead | e2e/node |
| 46 | Search Console files in other languages | unit/phase4 |

## Phase 5: built and tested

| # | Case | Test file |
|---|---|---|
| 47 | Panel asked from another computer, or through a foreign host name | unit/panel, e2e/panel |
| 48 | Panel adds nothing to a finished build | e2e/panel |
| 49 | 5,000 pages | unit/scale |
| 50 | Site under a path, address given with or without it | unit/probe; by hand on a second site |
| 51 | First page missing, looping or leaving the site: the check fails | unit/probe |
| 52 | Linked page returns 404 or 500, or does not answer | unit/probe |
| 53 | Project folder copied or moved after a build | e2e/content |
| 54 | File name with no Latin letters; pages from the i18n module | by hand on a second site |

## 0.7.0: built and tested

| # | Case | Test file |
|---|---|---|
| 55 | 62 planted faults, 29 clean pages that look suspicious | benchmark, unit/guidelines |
| 56 | Conflicting robots rules, rules for other crawlers | unit/guidelines |
| 57 | Dates in other time zones, languages and spellings | benchmark |
| 58 | 3,000 pages compared for near-copies | unit/guidelines |
| 59 | Icon address that answers 200 with text | unit/guidelines, e2e/guidelines |
| 60 | Release that removes, hides or empties pages; nothing to compare | unit/guidelines, e2e/guidelines |
| 61 | Same address in our redirects and in Nuxt SEO's | unit/guidelines, e2e/guidelines |
| 62 | Site down for everyone is not blamed on a crawler rule | unit/guidelines |
| 63 | Page that fills the browser history, page wider than a phone | e2e/guidelines |
| 64 | Sitemap that leaves pages out; links to files and to closed areas | benchmark, unit/probe |
