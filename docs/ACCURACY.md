# Accuracy

Version 0.7.3 finds 62 of 62 planted faults, with 0 false alarms on 29 clean pages.

| Area | Found |
|---|---|
| Indexing | 12 of 12 |
| Search results | 9 of 9 |
| AI and Discover | 8 of 8 |
| Links | 7 of 7 |
| Images | 6 of 6 |
| Structured data | 6 of 6 |
| Honesty | 9 of 9 |
| Speed and phones | 4 of 4 |
| Pinterest | 1 of 1 |

Run it yourself with `pnpm benchmark`. The faults and clean pages are in `test/benchmark/site.ts`. We chose them ourselves, so read the score as a promise not to slip back, not as proof that every fault on every site is found.

## Planted faults

| Area | Fault | Finding |
|---|---|---|
| Indexing | Page in the sitemap is marked noindex | `sitemap-noindex` |
| Indexing | Page in the sitemap returns 404 | `sitemap-bad-status` |
| Indexing | Page in the sitemap redirects | `sitemap-redirect` |
| Indexing | Page behind a redirect has no title | `title-missing` |
| Indexing | Canonical address returns 404 | `canonical-broken` |
| Indexing | No canonical address | `canonical-missing` |
| Indexing | Two different canonical addresses | `canonical-multiple` |
| Indexing | Canonical points to another site | `canonical-other-site` |
| Indexing | Sitemap and canonical disagree | `sitemap-not-canonical` |
| Indexing | "Page not found" with status 200 | `soft-404` |
| Indexing | Language version does not link back | `hreflang-no-return` |
| Indexing | Page is missing from the sitemap | `sitemap-incomplete` |
| Search results | No title | `title-missing` |
| Search results | No description | `description-missing` |
| Search results | Two pages share a title | `title-duplicate` |
| Search results | Two pages share a description | `description-duplicate` |
| Search results | Half of the title is empty | `title-half` |
| Search results | Title says only "Untitled" | `title-vague` |
| Search results | Title repeats a word | `title-repeats` |
| Search results | Title and heading name different years | `title-old-year` |
| Search results | Two main headings | `h1-count` |
| AI and Discover | nosnippet keeps the page out of AI answers | `snippet-blocked` |
| AI and Discover | max-snippet:0 does the same | `snippet-blocked` |
| AI and Discover | data-nosnippet covers the whole article | `snippet-hidden-text` |
| AI and Discover | data-nosnippet on an element where it has no effect | `nosnippet-element` |
| AI and Discover | Large image previews are switched off | `preview-small` |
| AI and Discover | Main image too small for Discover | `discover-image-small` |
| AI and Discover | Main image is the logo | `discover-logo` |
| AI and Discover | Article names no main image | `discover-image-missing` |
| Links | Link to a missing page | `link-broken` |
| Links | Link to a page that crashes | `link-error` |
| Links | Link to a heading that does not exist | `link-place-missing` |
| Links | Link that only runs a script | `link-not-crawlable` |
| Links | Link without an address | `link-not-crawlable` |
| Links | Link text "click here" | `link-text-vague` |
| Links | Image link without any text | `link-no-text` |
| Images | Image without alt text | `image-alt-missing` |
| Images | Image file is missing | `image-broken` |
| Images | Image address returns a web page | `image-broken` |
| Images | Image of 900 KB | `image-heavy` |
| Images | First image loads lazily | `image-lazy-top` |
| Images | Image has no src, only a script attribute | `image-no-src` |
| Structured data | Structured data is not valid JSON | `jsonld-invalid` |
| Structured data | Date is not in ISO form | `schema-date` |
| Structured data | Changed before it was published | `schema-date-order` |
| Structured data | Article without an author | `schema-author-missing` |
| Structured data | Refers to an item that is not on the page | `schema-broken-reference` |
| Structured data | Product without offers or reviews | `schema-required` |
| Honesty | Author named only in structured data | `author-not-shown` |
| Honesty | Date named only in structured data | `date-not-shown` |
| Honesty | Readers see another date than Google | `date-differs` |
| Honesty | Publishing date in the future | `date-future` |
| Honesty | Rating that readers cannot see | `rating-not-shown` |
| Honesty | Affiliate link that is not marked | `affiliate-unmarked` |
| Honesty | Affiliate link without a disclosure | `affiliate-undisclosed` |
| Honesty | Two pages with nearly the same text | `content-same` |
| Honesty | Block of invisible text | `text-hidden` |
| Speed and phones | Not set up for phones | `viewport-missing` |
| Speed and phones | Script holds up the page | `script-blocking` |
| Speed and phones | File loaded over http | `mixed-content` |
| Speed and phones | Meta refresh instead of a redirect | `meta-refresh` |
| Pinterest | Rich Pins switched off | `rich-pin-off` |
