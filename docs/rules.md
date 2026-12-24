# The 33 rules

What `report` goes through, where each rule is written down, and which findings belong to it. This page is made from the code with `pnpm docs`.

"Technical" means the rule follows from how the web works, not from a page by Google or Pinterest.

## Google Search

### Pages open and return the right status

Source: [Google: technical requirements](https://developers.google.com/search/docs/essentials/technical)

Findings: `start-unavailable`, `page-unreachable`, `pages-unread`, `sitemap-bad-status`, `link-error`, `missing-page-error`, `pages-limited`, `copy-of-site`, `copy-hidden`, `copy-indexable`

### robots.txt lets Google read pages and their files

Source: [Google: robots.txt](https://developers.google.com/search/docs/crawling-indexing/robots/intro)

Findings: `robots-unavailable`, `robots-is-html`, `googlebot-blocked`, `bingbot-blocked`

### Nothing meant for search is marked noindex

Source: [Google: robots meta tag](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag)

Findings: `sitemap-noindex`, `canonical-noindex`, `rendered-robots`

### Missing pages say 404

Source: [Google: HTTP status codes](https://developers.google.com/search/docs/crawling-indexing/http-network-errors)

Findings: `soft-404`, `soft-404-site`, `missing-page-redirects`

### Each page has one clear address

Source: [Google: canonical addresses](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)

Findings: `canonical-missing`, `canonical-multiple`, `canonical-invalid`, `canonical-broken`, `canonical-other-site`, `canonical-query`, `canonical-tracking`, `sitemap-not-canonical`, `pagination-canonical`, `slash-duplicate`, `slash-temporary`, `rendered-canonical`

### The sitemap is complete, correct and honest about dates

Source: [Google: sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)

Findings: `sitemap-unavailable`, `sitemap-empty`, `sitemap-bad-url`, `sitemap-other-host`, `sitemap-redirect`, `sitemap-missing-page`, `sitemap-incomplete`, `sitemap-date-invalid`, `sitemap-date-future`, `sitemap-date-same`, `sitemap-too-long`

### Titles are complete, distinct and describe the page

Source: [Google: title links](https://developers.google.com/search/docs/appearance/title-link)

Findings: `title-missing`, `title-duplicate`, `title-half`, `title-vague`, `title-repeats`, `title-old-year`, `h1-count`, `rendered-title`, `rendered-heading`

Only you can judge: Would you click this title?

### Descriptions exist and differ

Source: [Google: snippets](https://developers.google.com/search/docs/appearance/snippet)

Findings: `description-missing`, `description-duplicate`

### Content does not depend on JavaScript

Source: [Google: JavaScript SEO](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)

Findings: `rendered-text-late`, `rendered-text-lost`, `rendered-links`, `rendered-error`, `rendered-moved`, `rendered-restless`

Opens pages in Chrome or Edge.

### Language versions point to each other

Source: [Google: localized versions](https://developers.google.com/search/docs/specialty/international/localized-versions)

Findings: `hreflang-invalid`, `hreflang-no-return`

### Dates are visible, true and the same everywhere

Source: [Google: publication dates](https://developers.google.com/search/docs/appearance/publication-dates)

Findings: `date-future`, `date-differs`, `date-not-shown`

Only you can judge: Did the text really change on the day it says?

### The site icon fits Google's rules

Source: [Google: favicons](https://developers.google.com/search/docs/appearance/favicon-in-search)

Findings: `favicon-missing`, `favicon-broken`, `favicon-format`, `favicon-shape`, `favicon-small`

### Pages are small enough to be read whole

Source: [Google: Googlebot](https://developers.google.com/search/docs/crawling-indexing/googlebot)

Findings: `html-too-big`

### Content helps people and shows who made it

Source: [Google: helpful content](https://developers.google.com/search/docs/fundamentals/creating-helpful-content)

Findings: `author-not-shown`, `content-thin`

Only you can judge: Does each article add something of your own: a test, a photo, a number, an opinion?

## Google AI features

### Pages may be quoted in search and AI answers

Source: [Google: AI optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide)

Findings: `snippet-blocked`, `snippet-short`, `snippet-hidden-text`, `nosnippet-element`

Only you can judge: In Search Console, check that your site is included in Search generative AI features.

### AI search engines can read the site

Source: Technical

Findings: `oai-searchbot-blocked`, `perplexitybot-blocked`, `claude-searchbot-blocked`

### The firewall lets crawlers in and shows them the same page

Source: [Google: spam policies (cloaking)](https://developers.google.com/search/docs/essentials/spam-policies)

Findings: `crawler-refused`, `crawler-other-content`, `googlebot-treated-differently`

Asks for pages under crawler names.

## Google Discover and images

### Articles have a large main image

Source: [Google: Discover](https://developers.google.com/search/docs/appearance/google-discover)

Findings: `preview-small`, `preview-not-large`, `discover-image-missing`, `discover-image-small`, `discover-image-shape`, `discover-logo`

### Images load and are described

Source: [Google: image SEO](https://developers.google.com/search/docs/appearance/google-images)

Findings: `image-alt-missing`, `image-no-src`, `image-broken`, `image-unread`, `images-limited`

Only you can judge: Do the pictures show your own work?

## Google spam policies

### No mass-produced or near-identical pages

Source: [Google: spam policies](https://developers.google.com/search/docs/essentials/spam-policies)

Findings: `content-same`, `content-lists`

Only you can judge: Was any page made only to catch a search?

### No hidden text, sneaky redirects or trapped back button

Source: [Google: spam policies](https://developers.google.com/search/docs/essentials/spam-policies)

Findings: `text-hidden`, `meta-refresh`, `back-button`

### Affiliate links are marked and disclosed

Source: [Google: qualify outbound links](https://developers.google.com/search/docs/crawling-indexing/qualify-outbound-links)

Findings: `affiliate-unmarked`, `affiliate-nofollow`, `affiliate-undisclosed`

Only you can judge: Do your reviews say who a product suits, and why?

## Links

### Links work and can be followed

Source: [Google: crawlable links](https://developers.google.com/search/docs/crawling-indexing/links-crawlable)

Findings: `link-broken`, `link-place-missing`, `link-not-crawlable`, `links-limited`

### Link words describe the page behind them

Source: [Google: crawlable links](https://developers.google.com/search/docs/crawling-indexing/links-crawlable)

Findings: `link-no-text`, `link-text-vague`, `links-generic-text`

### Every page is linked from another one

Source: [Google: crawlable links](https://developers.google.com/search/docs/crawling-indexing/links-crawlable)

Findings: `orphan-page`, `links-orphan`, `links-menu-only`, `links-deep`, `links-cornerstone`, `links-nofollow`

## Structured data

### Structured data is valid and complete

Source: [Google: structured data](https://developers.google.com/search/docs/appearance/structured-data/sd-policies)

Findings: `jsonld-invalid`, `schema-no-context`, `schema-broken-reference`, `schema-id-conflict`, `schema-required`, `schema-breadcrumb`, `schema-date`, `schema-date-order`, `schema-date-future`, `schema-relative-url`, `schema-retired`, `rendered-schema`

### It says only what readers can see

Source: [Google: structured data policies](https://developers.google.com/search/docs/appearance/structured-data/sd-policies)

Findings: `rating-not-shown`, `rating-self`, `schema-author-missing`, `schema-author-link`, `schema-author-organisation`

## Speed and phones

### Nothing in the page holds up the first view

Source: [Google: page experience](https://developers.google.com/search/docs/appearance/page-experience)

Findings: `image-lazy-top`, `image-size`, `image-heavy`, `script-blocking`, `frame-eager`, `inline-heavy`, `layout-shift`

Only you can judge: Look at Core Web Vitals in Search Console. Only real visits can measure speed.

### Pages are built for phones

Source: [Google: mobile-first indexing](https://developers.google.com/search/docs/crawling-indexing/mobile/mobile-sites-mobile-first-indexing)

Findings: `viewport-missing`, `phone-overflow`

### Everything loads over https

Source: [Google: page experience](https://developers.google.com/search/docs/appearance/page-experience)

Findings: `mixed-content`, `http-open`

Needs the live https address.

## Pinterest

### Pinterest can read pages and save images

Source: [Pinterest: Rich Pins](https://developers.pinterest.com/docs/web-features/article-rich-pins/)

Findings: `pinterestbot-blocked`, `rich-pin-off`, `pin-page-blocked`, `pin-rich`, `pin-nothing-to-save`

### Pins, boards and feeds are ready

Source: [Pinterest: help pages](https://help.pinterest.com/en/business)

Findings: every code that starts with `pin-`

Needs Pinterest settings and a build.

## Your own release

### No unpublished page can be read

Source: Technical

Findings: `draft-public`, `draft-linked`, `hidden-page-listed`, `file-too-big`

Run it in the project folder.
