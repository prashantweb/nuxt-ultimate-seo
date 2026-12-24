export type RedirectStatus = 301 | 302 | 307 | 308 | 410 | 451
export type MatchType = 'exact' | 'prefix' | 'regex'

export interface RedirectRuleInput {
  /** `/old`, `/old/**` (prefix) or a regular expression source when `match` is `regex`. */
  from: string
  /** Omit for 410 and 451. `/new/**` keeps the rest of the path. `$1` inserts a capture. */
  to?: string
  status?: RedirectStatus
  match?: MatchType
  /** What to do with the incoming query string. Default `preserve`. */
  query?: 'preserve' | 'drop'
  /** Free text shown in reports. */
  note?: string
}

export interface RedirectRule {
  from: string
  to?: string
  status: RedirectStatus
  match: MatchType
  query: 'preserve' | 'drop'
  /** Prefix rules only: append the part of the path after the prefix. */
  keepRest?: boolean
}

export type Severity = 'error' | 'warn' | 'info'
export type Evidence = 'google-documented' | 'pinterest-documented' | 'heuristic' | 'experimental' | 'technical'

export interface Finding {
  code: string
  severity: Severity
  evidence: Evidence
  message: string
  /** Path or rule the finding is about. */
  target?: string
  fix?: string
}

export interface PageRecord {
  /** Path in canonical form, without query string. */
  path: string
  status: number
  /** Set when the request was redirected. */
  redirectedTo?: string
  title: string
  description: string
  canonicals: string[]
  robots: string[]
  h1Count: number
  jsonLd: { valid: boolean, types: string[], error?: string, data?: unknown }[]
  /** Internal links found in the page, in canonical path form. */
  links: string[]
  hreflang: { lang: string, href: string }[]
  /** Every internal link, with its visible text. */
  anchors: Anchor[]
  /** The main content, one entry per paragraph, heading, list item and so on. */
  blocks: Block[]
  images: PageImage[]
  /** What the browser has to load or read before it can show the page. */
  load: { blocking: string[], frames: string[], inlineBytes: number }
  /** Links to numbered list pages, such as `/news?page=2`. */
  pagination: string[]
  /** Open Graph and Pinterest tags, by name. The first one wins. */
  meta: Record<string, string>
  lang: string
  text: string
  facts: PageFacts
}

/** Smaller things the guideline checks need. */
export interface PageFacts {
  /** Size of the HTML in bytes. */
  bytes: number
  /** Places a link like `/page#place` can point to. */
  ids: string[]
  h1: string[]
  /** Links to a place on a page of this site. */
  hashes: { path: string, hash: string }[]
  outbound: { url: string, rel: string[], text: string }[]
  /** Links that search engines cannot follow. */
  dead: { script: number, empty: number }
  /** Internal links without any text, image text or label. */
  unnamed: string[]
  icons: { href: string, type: string, sizes: string }[]
  /** Dates in `<time>` elements. */
  times: string[]
  /** Letters inside `data-nosnippet`, and elements where it has no effect. */
  muted: { letters: number, invalid: string[] }
  viewport: boolean
  /** Target of a meta refresh, if any. */
  refresh?: string
  /** Files loaded over plain http. */
  insecure: string[]
  /** Text hidden from people with inline styles. */
  hidden: string[]
}

export interface Anchor {
  path: string
  text: string
  nofollow: boolean
  sponsored?: boolean
  /** False for menus, headers and footers. */
  content: boolean
}

export interface PageImage {
  src: string
  alt?: string
  nopin: boolean
  lazy: boolean
  /** Has width and height, or a size in its style. */
  sized: boolean
  /** Letters of main content before it. Missing outside the main content. */
  after?: number
}

export interface Block { tag: string, text: string }
