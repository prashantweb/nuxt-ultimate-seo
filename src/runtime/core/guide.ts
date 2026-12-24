import type { Finding } from './types'

export interface Guideline {
  id: string
  group: 'Google Search' | 'Google AI features' | 'Google Discover and images' | 'Google spam policies' | 'Links' | 'Structured data' | 'Speed and phones' | 'Pinterest' | 'Your own release'
  title: string
  /** Where the rule is written down. */
  source: string
  url?: string
  /** Findings that mean the rule is broken or needs a look. */
  codes: string[]
  /** What a person has to judge, because no program can. */
  person?: string
  /** Needs a step that is not part of every run. */
  needs?: 'browser' | 'crawlers' | 'pins' | 'project' | 'live'
}

const G = 'https://developers.google.com/search/docs/'

/** Every written rule the package can test, with the findings that belong to it. */
export const GUIDELINES: Guideline[] = [
  // --- Google Search ---
  { id: 'reachable', group: 'Google Search', title: 'Pages open and return the right status', source: 'Google: technical requirements', url: `${G}essentials/technical`, codes: ['start-unavailable', 'page-unreachable', 'pages-unread', 'sitemap-bad-status', 'link-error', 'missing-page-error', 'pages-limited', 'copy-of-site', 'copy-hidden', 'copy-indexable'] },
  { id: 'robots', group: 'Google Search', title: 'robots.txt lets Google read pages and their files', source: 'Google: robots.txt', url: `${G}crawling-indexing/robots/intro`, codes: ['robots-unavailable', 'robots-is-html', 'googlebot-blocked', 'bingbot-blocked'] },
  { id: 'indexable', group: 'Google Search', title: 'Nothing meant for search is marked noindex', source: 'Google: robots meta tag', url: `${G}crawling-indexing/robots-meta-tag`, codes: ['sitemap-noindex', 'canonical-noindex', 'rendered-robots'] },
  { id: 'missing', group: 'Google Search', title: 'Missing pages say 404', source: 'Google: HTTP status codes', url: `${G}crawling-indexing/http-network-errors`, codes: ['soft-404', 'soft-404-site', 'missing-page-redirects'] },
  { id: 'canonical', group: 'Google Search', title: 'Each page has one clear address', source: 'Google: canonical addresses', url: `${G}crawling-indexing/consolidate-duplicate-urls`, codes: ['canonical-missing', 'canonical-multiple', 'canonical-invalid', 'canonical-broken', 'canonical-other-site', 'canonical-query', 'canonical-tracking', 'sitemap-not-canonical', 'pagination-canonical', 'slash-duplicate', 'slash-temporary', 'rendered-canonical'] },
  { id: 'sitemap', group: 'Google Search', title: 'The sitemap is complete, correct and honest about dates', source: 'Google: sitemaps', url: `${G}crawling-indexing/sitemaps/build-sitemap`, codes: ['sitemap-unavailable', 'sitemap-empty', 'sitemap-bad-url', 'sitemap-other-host', 'sitemap-redirect', 'sitemap-missing-page', 'sitemap-incomplete', 'sitemap-date-invalid', 'sitemap-date-future', 'sitemap-date-same', 'sitemap-too-long'] },
  { id: 'titles', group: 'Google Search', title: 'Titles are complete, distinct and describe the page', source: 'Google: title links', url: `${G}appearance/title-link`, codes: ['title-missing', 'title-duplicate', 'title-half', 'title-vague', 'title-repeats', 'title-old-year', 'h1-count', 'rendered-title', 'rendered-heading'], person: 'Would you click this title?' },
  { id: 'descriptions', group: 'Google Search', title: 'Descriptions exist and differ', source: 'Google: snippets', url: `${G}appearance/snippet`, codes: ['description-missing', 'description-duplicate'] },
  { id: 'javascript', group: 'Google Search', title: 'Content does not depend on JavaScript', source: 'Google: JavaScript SEO', url: `${G}crawling-indexing/javascript/javascript-seo-basics`, codes: ['rendered-text-late', 'rendered-text-lost', 'rendered-links', 'rendered-error', 'rendered-moved', 'rendered-restless'], needs: 'browser' },
  { id: 'languages', group: 'Google Search', title: 'Language versions point to each other', source: 'Google: localized versions', url: `${G}specialty/international/localized-versions`, codes: ['hreflang-invalid', 'hreflang-no-return'] },
  { id: 'dates', group: 'Google Search', title: 'Dates are visible, true and the same everywhere', source: 'Google: publication dates', url: `${G}appearance/publication-dates`, codes: ['date-future', 'date-differs', 'date-not-shown'], person: 'Did the text really change on the day it says?' },
  { id: 'icon', group: 'Google Search', title: 'The site icon fits Google\'s rules', source: 'Google: favicons', url: `${G}appearance/favicon-in-search`, codes: ['favicon-missing', 'favicon-broken', 'favicon-format', 'favicon-shape', 'favicon-small'] },
  { id: 'size', group: 'Google Search', title: 'Pages are small enough to be read whole', source: 'Google: Googlebot', url: `${G}crawling-indexing/googlebot`, codes: ['html-too-big'] },
  { id: 'people', group: 'Google Search', title: 'Content helps people and shows who made it', source: 'Google: helpful content', url: `${G}fundamentals/creating-helpful-content`, codes: ['author-not-shown', 'content-thin'], person: 'Does each article add something of your own: a test, a photo, a number, an opinion?' },

  // --- AI ---
  { id: 'ai-snippet', group: 'Google AI features', title: 'Pages may be quoted in search and AI answers', source: 'Google: AI optimization guide', url: `${G}fundamentals/ai-optimization-guide`, codes: ['snippet-blocked', 'snippet-short', 'snippet-hidden-text', 'nosnippet-element'], person: 'In Search Console, check that your site is included in Search generative AI features.' },
  { id: 'ai-crawlers', group: 'Google AI features', title: 'AI search engines can read the site', source: 'Technical', codes: ['oai-searchbot-blocked', 'perplexitybot-blocked', 'claude-searchbot-blocked'] },
  { id: 'firewall', group: 'Google AI features', title: 'The firewall lets crawlers in and shows them the same page', source: 'Google: spam policies (cloaking)', url: `${G}essentials/spam-policies`, codes: ['crawler-refused', 'crawler-other-content', 'googlebot-treated-differently'], needs: 'crawlers' },

  // --- Discover and images ---
  { id: 'discover', group: 'Google Discover and images', title: 'Articles have a large main image', source: 'Google: Discover', url: `${G}appearance/google-discover`, codes: ['preview-small', 'preview-not-large', 'discover-image-missing', 'discover-image-small', 'discover-image-shape', 'discover-logo'] },
  { id: 'images', group: 'Google Discover and images', title: 'Images load and are described', source: 'Google: image SEO', url: `${G}appearance/google-images`, codes: ['image-alt-missing', 'image-no-src', 'image-broken', 'image-unread', 'images-limited'], person: 'Do the pictures show your own work?' },

  // --- Spam ---
  { id: 'copies', group: 'Google spam policies', title: 'No mass-produced or near-identical pages', source: 'Google: spam policies', url: `${G}essentials/spam-policies`, codes: ['content-same', 'content-lists'], person: 'Was any page made only to catch a search?' },
  { id: 'hidden', group: 'Google spam policies', title: 'No hidden text, sneaky redirects or trapped back button', source: 'Google: spam policies', url: `${G}essentials/spam-policies`, codes: ['text-hidden', 'meta-refresh', 'back-button'] },
  { id: 'paid', group: 'Google spam policies', title: 'Affiliate links are marked and disclosed', source: 'Google: qualify outbound links', url: `${G}crawling-indexing/qualify-outbound-links`, codes: ['affiliate-unmarked', 'affiliate-nofollow', 'affiliate-undisclosed'], person: 'Do your reviews say who a product suits, and why?' },

  // --- Links ---
  { id: 'links', group: 'Links', title: 'Links work and can be followed', source: 'Google: crawlable links', url: `${G}crawling-indexing/links-crawlable`, codes: ['link-broken', 'link-place-missing', 'link-not-crawlable', 'links-limited'] },
  { id: 'link-text', group: 'Links', title: 'Link words describe the page behind them', source: 'Google: crawlable links', url: `${G}crawling-indexing/links-crawlable`, codes: ['link-no-text', 'link-text-vague', 'links-generic-text'] },
  { id: 'orphans', group: 'Links', title: 'Every page is linked from another one', source: 'Google: crawlable links', url: `${G}crawling-indexing/links-crawlable`, codes: ['orphan-page', 'links-orphan', 'links-menu-only', 'links-deep', 'links-cornerstone', 'links-nofollow'] },

  // --- Structured data ---
  { id: 'schema', group: 'Structured data', title: 'Structured data is valid and complete', source: 'Google: structured data', url: `${G}appearance/structured-data/sd-policies`, codes: ['jsonld-invalid', 'schema-no-context', 'schema-broken-reference', 'schema-id-conflict', 'schema-required', 'schema-breadcrumb', 'schema-date', 'schema-date-order', 'schema-date-future', 'schema-relative-url', 'schema-retired', 'rendered-schema'] },
  { id: 'schema-true', group: 'Structured data', title: 'It says only what readers can see', source: 'Google: structured data policies', url: `${G}appearance/structured-data/sd-policies`, codes: ['rating-not-shown', 'rating-self', 'schema-author-missing', 'schema-author-link', 'schema-author-organisation'] },

  // --- Speed ---
  { id: 'speed', group: 'Speed and phones', title: 'Nothing in the page holds up the first view', source: 'Google: page experience', url: `${G}appearance/page-experience`, codes: ['image-lazy-top', 'image-size', 'image-heavy', 'script-blocking', 'frame-eager', 'inline-heavy', 'layout-shift'], person: 'Look at Core Web Vitals in Search Console. Only real visits can measure speed.' },
  { id: 'phones', group: 'Speed and phones', title: 'Pages are built for phones', source: 'Google: mobile-first indexing', url: `${G}crawling-indexing/mobile/mobile-sites-mobile-first-indexing`, codes: ['viewport-missing', 'phone-overflow'] },
  { id: 'secure', group: 'Speed and phones', title: 'Everything loads over https', source: 'Google: page experience', url: `${G}appearance/page-experience`, codes: ['mixed-content', 'http-open'], needs: 'live' },

  // --- Pinterest ---
  { id: 'pinterest', group: 'Pinterest', title: 'Pinterest can read pages and save images', source: 'Pinterest: Rich Pins', url: 'https://developers.pinterest.com/docs/web-features/article-rich-pins/', codes: ['pinterestbot-blocked', 'rich-pin-off', 'pin-page-blocked', 'pin-rich', 'pin-nothing-to-save'] },
  { id: 'pins', group: 'Pinterest', title: 'Pins, boards and feeds are ready', source: 'Pinterest: help pages', url: 'https://help.pinterest.com/en/business', codes: [], needs: 'pins' },

  // --- Release ---
  { id: 'drafts', group: 'Your own release', title: 'No unpublished page can be read', source: 'Technical', codes: ['draft-public', 'draft-linked', 'hidden-page-listed', 'file-too-big'], needs: 'project' },
]

/** `pin-image-robots` and the like belong to the Pinterest entry. */
const known = new Map(GUIDELINES.flatMap(g => g.codes.map(c => [c, g.id] as const)))
export function guidelineOf(code: string): string | undefined {
  return known.get(code) ?? (/^pin(?:ned)?-/.test(code) ? 'pins' : code.endsWith('-blocked') ? 'ai-crawlers' : undefined)
}

export type Verdict = 'pass' | 'note' | 'improve' | 'fix' | 'untested'
export interface Judged { guideline: Guideline, verdict: Verdict, findings: Finding[] }

/** Sorts findings under the rules they belong to. */
export function judge(findings: Finding[], done: Set<string>): Judged[] {
  return GUIDELINES.map((guideline) => {
    const own = findings.filter(f => guidelineOf(f.code) === guideline.id)
    const verdict: Verdict = own.some(f => f.severity === 'error')
      ? 'fix'
      : own.some(f => f.severity === 'warn')
        ? 'improve'
        : guideline.needs && !done.has(guideline.needs)
          ? 'untested'
          : own.length ? 'note' : 'pass'
    return { guideline, verdict, findings: own }
  })
}
