import type { Finding, PageRecord } from './types'
import { DISCLOSURE, isAffiliateLink } from './affiliate'
import { hasNoindex } from './audit'
import { GENERIC_TEXT } from './links'
import { canonicalPath, stripSlash } from './url'

export interface GuidelineOptions {
  site: string
  now?: number
  /** Your own affiliate hosts or paths, such as `partner.example` or `/go/`. */
  affiliates?: string[]
}

type Node = Record<string, unknown>
const list = (value: unknown): unknown[] => value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]
const isNode = (value: unknown): value is Node => !!value && typeof value === 'object' && !Array.isArray(value)
const typed = (node: Node, name: RegExp) => list(node['@type']).some(t => name.test(String(t)))
const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const cut = (text: string, length = 70) => text.length > length ? `${text.slice(0, length - 3).trimEnd()}...` : text

/** Googlebot ignores what comes after this many bytes of a page. */
const HTML_LIMIT = 2 * 1024 * 1024
const DAY = 86_400_000

export function nodesOf(page: PageRecord): Node[] {
  const nodes: Node[] = []
  const queue: unknown[] = page.jsonLd.filter(b => b.valid).map(b => b.data)
  while (queue.length && nodes.length < 5000) {
    const value = queue.shift()
    if (Array.isArray(value)) {
      queue.push(...value)
    }
    else if (isNode(value)) {
      nodes.push(value)
      queue.push(...Object.values(value).filter(v => typeof v === 'object'))
    }
  }
  return nodes
}

const ARTICLE = /^(?:https?:\/\/schema\.org\/)?(?:\w*Article|BlogPosting|Report)$/
export const isArticle = (page: PageRecord) => page.meta['og:type']?.toLowerCase() === 'article' || nodesOf(page).some(n => typed(n, ARTICLE))
export const isShown = (page: PageRecord) => page.status === 200 && !page.redirectedTo && !page.robots.some(hasNoindex)

/** The strictest limits that apply to Google, as Google combines them. */
export function readLimits(robots: string[]): { snippet: number, image?: 'none' | 'standard' | 'large' } {
  let snippet = -1
  let image: 'none' | 'standard' | 'large' | undefined
  const order = ['none', 'standard', 'large'] as const
  for (const value of robots) {
    let agent = ''
    for (const part of value.toLowerCase().split(',')) {
      let rule = part.trim()
      const named = /^([\w-]+)\s*:(.*)$/.exec(rule)
      if (named && !/^(?:max-|unavailable_after)/.test(rule)) {
        agent = named[1]!
        rule = named[2]!.trim()
      }
      if (agent && agent !== 'googlebot')
        continue
      const size = /^max-snippet\s*:\s*(-?\d+)$/.exec(rule)
      if (rule === 'nosnippet')
        snippet = 0
      else if (size && Number(size[1]) >= 0)
        snippet = snippet < 0 ? Number(size[1]) : Math.min(snippet, Number(size[1]))
      const preview = /^max-image-preview\s*:\s*(none|standard|large)$/.exec(rule)?.[1] as typeof image
      if (preview)
        image = image && order.indexOf(image) < order.indexOf(preview) ? image : preview
    }
  }
  return { snippet, image }
}

/** A date the way people write it, in English and in the language of the page. */
function written(time: number, lang: string): string[] {
  const out = new Set<string>()
  // The page may show the day of another time zone.
  for (const shift of [0, -DAY, DAY]) {
    const date = new Date(time + shift)
    const [y, m, d] = [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()]
    const two = (n: number) => String(n).padStart(2, '0')
    for (const text of [`${y}-${two(m)}-${two(d)}`, `${two(d)}/${two(m)}/${y}`, `${d}/${m}/${y}`, `${m}/${d}/${y}`, `${two(m)}/${two(d)}/${y}`, `${two(d)}.${two(m)}.${y}`, `${d}.${m}.${y}`, `${two(d)}-${two(m)}-${y}`])
      out.add(plain(text))
    for (const tag of new Set(['en', lang || 'en'])) {
      for (const month of ['long', 'short'] as const) {
        try {
          const parts = new Intl.DateTimeFormat(tag, { day: 'numeric', month, year: 'numeric', timeZone: 'UTC' }).formatToParts(date)
          const name = plain(parts.find(p => p.type === 'month')?.value ?? '')
          out.add(plain(parts.map(p => p.value).join('')))
          for (const text of [`${d} ${name} ${y}`, `${name} ${d} ${y}`, `${two(d)} ${name} ${y}`])
            out.add(text)
          for (const end of ['st', 'nd', 'rd', 'th'])
            out.add(`${d}${end} ${name} ${y}`).add(`${name} ${d}${end} ${y}`)
        }
        catch {
          // A language code that does not exist; English still counts.
        }
      }
    }
  }
  return [...out].filter(Boolean)
}

/** Checks from the written guidance of Google and Pinterest that a page's source can answer. */
export function checkGuidelines(pages: PageRecord[], { site, now = Date.now(), affiliates = [] }: GuidelineOptions): Finding[] {
  const findings: Finding[] = []
  const add = (severity: Finding['severity'], code: string, target: string, message: string, fix?: string, evidence: Finding['evidence'] = 'google-documented') =>
    findings.push({ severity, code, target, message, fix, evidence })
  const origin = new URL(site).origin
  const shown = pages.filter(isShown)
  const read = pages.filter(p => p.status === 200 && !p.redirectedTo)
  const byPath = new Map(read.map(p => [stripSlash(p.path), p]))
  /** One finding for many pages, so a habit of the theme is not reported a hundred times. */
  const group = (severity: Finding['severity'], code: string, hits: string[], message: (count: number, first: string) => string, fix?: string, evidence?: Finding['evidence']) => {
    if (hits.length)
      add(severity, code, hits[0]!, message(hits.length, hits[0]!), fix, evidence)
  }

  // --- What Google may show ---------------------------------------------------
  const notLarge: string[] = []
  for (const page of shown) {
    const { path, facts } = page
    const { snippet, image } = readLimits(page.robots)
    if (snippet === 0)
      add('warn', 'snippet-blocked', path, `${path} lets Google show no text. It also keeps the page out of AI Overviews and AI Mode.`, 'Remove nosnippet or max-snippet:0, unless this is intended.')
    else if (snippet > 0 && snippet < 50)
      add('warn', 'snippet-short', path, `${path} lets Google show only ${snippet} letters of text.`, 'Raise max-snippet, or remove it.')
    if (image === 'none' || image === 'standard')
      add('warn', 'preview-small', path, `${path} limits image previews to "${image}", so Google Discover cannot show a large image.`, 'Use max-image-preview:large.')
    else if (!image && isArticle(page))
      notLarge.push(path)
    if (facts.muted.invalid.length)
      add('warn', 'nosnippet-element', path, `${path} uses data-nosnippet on <${facts.muted.invalid[0]}>, where Google ignores it.`, 'Put it on a span, div or section.')
    const letters = page.blocks.reduce((sum, b) => sum + b.text.length, 0)
    if (letters > 200 && facts.muted.letters / letters > 0.5)
      add('warn', 'snippet-hidden-text', path, `data-nosnippet covers about ${Math.min(100, Math.round(facts.muted.letters / letters * 100))}% of the text on ${path}.`, 'Mark only the parts that must stay out of search results.')
    if (facts.bytes > HTML_LIMIT)
      add('warn', 'html-too-big', path, `${path} is ${(facts.bytes / 1024 / 1024).toFixed(1)} MB of HTML. Googlebot may read only the first 2 MB.`, 'Move data and styles out of the page.')
    if (!facts.viewport)
      add('warn', 'viewport-missing', path, `${path} has no viewport tag, so phones show it as a small desktop page.`, 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.')
    if (facts.refresh)
      add('warn', 'meta-refresh', path, `${path} sends visitors on with a meta refresh to ${facts.refresh}.`, 'Use a server redirect.')
    if (facts.insecure.length)
      add('warn', 'mixed-content', path, `${path} loads ${facts.insecure.length} file(s) over plain http, for example ${cut(facts.insecure[0]!)}. Browsers may block them.`, 'Use https addresses.', 'technical')
    const stuffed = facts.hidden.filter(t => t.length >= 100)
    if (stuffed.length)
      add('warn', 'text-hidden', path, `${path} hides ${stuffed.reduce((s, t) => s + t.length, 0)} letters of text with an inline style: "${cut(stuffed[0]!, 50)}".`, 'Hidden text written for search engines breaks Google\'s spam policy. Text for screen readers is fine; use a class for it.')
  }
  group('warn', 'preview-not-large', notLarge, (n, p) => `${n} article(s) do not set max-image-preview:large, for example ${p}. Google Discover needs it to show large images.`, 'Add it to your robots meta tag.')

  // --- Titles -------------------------------------------------------------------
  const names = new Set([new URL(site).hostname.replace(/^www\./, '').split('.')[0]!, ...pages.map(p => p.meta['og:site_name'] ?? '')].map(plain).filter(Boolean))
  for (const page of shown.filter(p => p.title)) {
    const { path, title } = page
    const parts = title.split(/\s+[|\u2013\u2014\-\u00B7\u2022:]\s+|^[|\u2013\u2014\-\u00B7\u2022]\s*|\s*[|\u2013\u2014\-\u00B7\u2022]$/).map(plain)
    if (parts.length > 1 && parts.some(p => !p))
      add('warn', 'title-half', path, `Part of the title of ${path} is empty: "${cut(title)}".`, 'Check the data the title is built from.')
    const own = parts.filter(p => p && !names.has(p))
    if (path !== '/' && own.length <= 1 && /^(?:home|homepage|untitled|page|post|index|nuxt app|document|new page|welcome to nuxt)?$/.test(own[0] ?? ''))
      add('warn', 'title-vague', path, `The title of ${path} says little about the page: "${cut(title)}".`, 'Describe the page.')
    if (path === '/' && /^(?:nuxt app|welcome to nuxt|untitled|document|home|homepage)$/.test(plain(title)))
      add('warn', 'title-vague', path, `The home page is titled "${title}".`, 'Name the site and what it offers.')
    const counts = new Map<string, number>()
    for (const word of plain(title).split(' ').filter(w => w.length > 3))
      counts.set(word, (counts.get(word) ?? 0) + 1)
    const most = [...counts].sort((a, b) => b[1] - a[1])[0]
    if (most && most[1] >= 3)
      add('warn', 'title-repeats', path, `The title of ${path} says "${most[0]}" ${most[1]} times.`, 'Say it once. Repeated words look like spam.')
    const year = (text: string) => [...text.matchAll(/\b20[1-4]\d\b/g)].map(m => Number(m[0]))
    const [inTitle, inHeading] = [year(title), year(page.facts.h1[0] ?? '')]
    if (inTitle.length && inHeading.length && !inTitle.some(y => inHeading.includes(y)))
      add('warn', 'title-old-year', path, `The title of ${path} says ${inTitle[0]}, but its heading says ${inHeading[0]}.`, 'Update both.')
  }

  // --- Links --------------------------------------------------------------------
  const vague = new Map<string, string[]>()
  for (const page of read) {
    const { path, facts } = page
    const missing = new Set<string>()
    for (const { path: to, hash } of facts.hashes) {
      const target = byPath.get(stripSlash(to))
      let name = hash
      try {
        name = decodeURIComponent(hash)
      }
      catch {
        // Not encoded properly; compare as it stands.
      }
      // Text fragments, "back to top" and addresses of an app are not places on the page.
      if (target && !/^(?:top$|:~:|[!/])/.test(name) && !target.facts.ids.includes(name) && !target.facts.ids.includes(hash))
        missing.add(`${to === path ? '' : to}#${name}`)
    }
    if (missing.size)
      add('warn', 'link-place-missing', path, `${path} links to ${missing.size === 1 ? 'a place' : `${missing.size} places`} that do${missing.size === 1 ? 'es' : ''} not exist, for example ${[...missing][0]}.`, 'Give the heading that id, or change the link.', 'technical')
    if (facts.dead.script + facts.dead.empty)
      add('warn', 'link-not-crawlable', path, `${path} has ${facts.dead.script + facts.dead.empty} link(s) without a real address, so search engines cannot follow them.`, 'Give each <a> an href, or use a <button> for actions.')
    if (facts.unnamed.length)
      add('warn', 'link-no-text', path, `${path} has a link to ${facts.unnamed[0]} without any text${facts.unnamed.length > 1 ? `, and ${facts.unnamed.length - 1} more` : ''}.`, 'Add words, or alt text when the link is an image.')
    for (const anchor of page.anchors.filter(a => a.content)) {
      const text = plain(anchor.text)
      if (GENERIC_TEXT.has(text))
        vague.set(path, [...vague.get(path) ?? [], text])
    }
  }
  for (const [path, texts] of vague)
    add('warn', 'link-text-vague', path, `${path} has ${texts.length} text link(s) that say only "${texts[0]}".`, 'Use words that describe the page behind the link.')

  // --- Affiliate links ------------------------------------------------------------
  for (const page of shown) {
    const paid = [
      ...page.facts.outbound.filter(o => isAffiliateLink(o.url, affiliates)),
      ...page.anchors.filter(a => affiliates.some(o => o.startsWith('/')) && isAffiliateLink(a.path, affiliates)).map(a => ({ url: a.path, rel: a.nofollow ? ['nofollow'] : a.sponsored ? ['sponsored'] : [], text: a.text })),
    ]
    if (!paid.length)
      continue
    const bare = paid.filter(o => !o.rel.includes('sponsored') && !o.rel.includes('nofollow'))
    if (bare.length)
      add('warn', 'affiliate-unmarked', page.path, `${page.path} has ${bare.length} affiliate link(s) that are not marked, for example ${cut(bare[0]!.url)}.`, 'Add rel="sponsored".')
    else if (paid.some(o => !o.rel.includes('sponsored')))
      add('info', 'affiliate-nofollow', page.path, `${page.path} marks affiliate links with nofollow. Google accepts it and prefers "sponsored".`)
    if (!DISCLOSURE.test(page.text))
      add('warn', 'affiliate-undisclosed', page.path, `${page.path} has affiliate links, but no words that say so were found.`, 'Tell readers near the top that you may earn a commission. Rules differ by country, and this check cannot judge them.', 'heuristic')
  }

  // --- Images -----------------------------------------------------------------------
  for (const page of shown) {
    const silent = page.images.filter(i => i.alt === undefined && i.src)
    if (silent.length)
      add('warn', 'image-alt-missing', page.path, `${page.path} has ${silent.length} image(s) without alt text, for example ${cut(silent[0]!.src)}.`, 'Describe the image, or use alt="" for pure decoration.')
    const empty = page.images.filter(i => !i.src)
    if (empty.length)
      add('warn', 'image-no-src', page.path, `${page.path} has ${empty.length} image(s) without a src, so Google cannot find them.`, 'Keep a src next to srcset or lazy-loading attributes.')
  }

  // --- People and dates ---------------------------------------------------------------
  for (const page of shown) {
    const { path } = page
    const text = plain(page.text)
    const has = (value: string) => ` ${text} `.includes(` ${value} `)
    const nodes = nodesOf(page)
    const ids = new Map(nodes.filter(n => typeof n['@id'] === 'string' && Object.keys(n).length > 2).map(n => [n['@id'] as string, n]))
    const article = nodes.find(n => typed(n, ARTICLE))
    if (article) {
      const people = list(article.author).map(a => isNode(a) ? ids.get(a['@id'] as string) ?? a : { 'name': a, '@type': 'Person' } as Node).filter(a => typed(a, /Person$/) && typeof a.name === 'string')
      const unseen = people.filter((a) => {
        const parts = plain(a.name as string).split(' ')
        return parts[0] && !has(plain(a.name as string)) && !(parts.length > 1 && has(parts.at(-1)!))
      })
      if (unseen.length)
        add('warn', 'author-not-shown', path, `The structured data of ${path} names ${unseen[0]!.name as string} as the author, but readers cannot see that name.`, 'Show the author on the page.')
      const times = (['datePublished', 'dateModified'] as const).flatMap(key => list(article[key]).map(v => /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? Date.parse(String(v)) : Number.NaN).filter(t => !Number.isNaN(t)).map(time => ({ key, time })))
      if (times.some(t => t.key === 'datePublished' && t.time > now + DAY))
        add('warn', 'date-future', path, `${path} says it will be published on ${new Date(times.find(t => t.time > now + DAY)!.time).toISOString().slice(0, 10)}, which is in the future.`, 'Use the real date.')
      const visible = page.facts.times.map(t => Date.parse(t)).filter(t => !Number.isNaN(t))
      const near = (a: number, b: number) => Math.abs(a - b) < DAY * 1.5
      if (times.length && !times.some(t => visible.some(v => near(v, t.time)) || written(t.time, page.lang).some(has)))
        add('warn', visible.length ? 'date-differs' : 'date-not-shown', path, visible.length ? `The dates readers see on ${path} differ from its structured data (${new Date(times[0]!.time).toISOString().slice(0, 10)}).` : `${path} has a date in its structured data that readers cannot see.`, visible.length ? 'Use the same date in both places.' : 'Show the date, for example "Updated 24 December 2026".')
    }
    for (const node of nodes) {
      const rating = isNode(node.aggregateRating) ? node.aggregateRating : typed(node, /AggregateRating$/) ? node : undefined
      if (rating && rating.ratingValue !== undefined && !page.text.includes(String(rating.ratingValue).replace(/\.0+$/, ''))) {
        add('warn', 'rating-not-shown', path, `The structured data of ${path} has a rating of ${String(rating.ratingValue)} that readers cannot see.`, 'Show the rating on the page, or remove the markup.')
        break
      }
    }
    const self = nodes.find(n => typed(n, /(?:Organization|LocalBusiness)$/) && (n.aggregateRating || n.review) && (!n.url || String(n.url).startsWith(origin)))
    if (self)
      add('warn', 'rating-self', path, `${path} rates its own business in structured data. Google does not show stars for that.`, 'Remove the rating from your organisation\'s markup.')
  }

  // --- Pinterest ------------------------------------------------------------------------
  const off = shown.filter(p => /^(?:false|0|no)$/i.test(p.meta['pinterest-rich-pin'] ?? '')).map(p => p.path)
  group('warn', 'rich-pin-off', off, (n, p) => `${n} page(s) switch Rich Pins off, for example ${p}.`, 'Remove the pinterest-rich-pin tag.', 'pinterest-documented')

  return [...findings, ...checkSameness(shown)]
}

const SIZE = 32
const BANDS = 8
function hash(text: string, seed: number): number {
  let h = seed ^ 0x811C9DC5
  for (let i = 0; i < text.length; i++)
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  h ^= h >>> 15
  h = Math.imul(h, 0x85EBCA6B)
  return (h ^ h >>> 13) >>> 0
}

/** Pages that say nearly the same, after leaving out what the whole site repeats. */
export function checkSameness(pages: PageRecord[]): Finding[] {
  const findings: Finding[] = []
  const usage = new Map<string, number>()
  for (const page of pages)
    new Set(page.blocks.map(b => plain(b.text))).forEach(t => usage.set(t, (usage.get(t) ?? 0) + 1))
  const common = Math.max(3, pages.length * 0.3)
  const own = pages.map((page) => {
    const words = page.blocks.map(b => plain(b.text)).filter(t => t && usage.get(t)! < common).join(' ').split(' ').filter(Boolean)
    const parts = new Set<string>()
    for (let i = 0; i + 4 <= words.length; i++)
      parts.add(words.slice(i, i + 4).join(' '))
    const linked = page.anchors.filter(a => a.content).reduce((sum, a) => sum + a.text.length, 0)
    const all = page.blocks.reduce((sum, b) => sum + b.text.length, 0)
    return { page, words: words.length, parts, list: all > 0 && linked / all > 0.5 }
  })
  // Compare only pages that share a band of their fingerprint, so big sites stay fast.
  const buckets = new Map<string, number[]>()
  own.forEach(({ words, parts }, index) => {
    if (words < 40)
      return
    const print = new Uint32Array(SIZE).fill(0xFFFFFFFF)
    for (const part of parts) {
      const base = hash(part, 0)
      for (let i = 0; i < SIZE; i++) {
        const value = (Math.imul(base ^ i * 0x9E3779B1, 0x5BD1E995) ^ base >>> (i % 16)) >>> 0
        if (value < print[i]!)
          print[i] = value
      }
    }
    for (let b = 0; b < BANDS; b++) {
      const key = `${b}:${print.slice(b * SIZE / BANDS, (b + 1) * SIZE / BANDS).join(',')}`
      buckets.set(key, [...buckets.get(key) ?? [], index])
    }
  })
  const group = own.map((_, i) => i)
  const root = (i: number): number => group[i] === i ? i : (group[i] = root(group[i]!))
  const tested = new Set<number>()
  for (const members of buckets.values()) {
    for (let x = 1; x < members.length; x++) {
      // Chaining neighbours is enough to join a group, without comparing every pair.
      const [a, b] = [members[x - 1]!, members[x]!]
      const pair = a * pages.length + b
      if (tested.has(pair) || root(a) === root(b))
        continue
      tested.add(pair)
      const [small, large] = own[a]!.parts.size < own[b]!.parts.size ? [own[a]!.parts, own[b]!.parts] : [own[b]!.parts, own[a]!.parts]
      let shared = 0
      small.forEach(p => shared += Number(large.has(p)))
      if (shared / (small.size + large.size - shared) >= 0.7)
        group[root(b)] = root(a)
    }
  }
  const lists = new Set(own.filter(o => o.list).map(o => o.page.path))
  const groups = new Map<number, string[]>()
  own.forEach(({ page }, i) => groups.set(root(i), [...groups.get(root(i)) ?? [], page.path]))
  for (const paths of groups.values()) {
    if (paths.length > 1 && paths.every(p => lists.has(p)))
      findings.push({ severity: 'info', code: 'content-lists', evidence: 'heuristic', target: paths[0]!, message: `${paths.length} list pages show nearly the same items: ${paths.slice(0, 3).join(', ')}${paths.length > 3 ? ' and more' : ''}.`, fix: 'Normal on a young site. A sentence or two of its own on each list helps readers tell them apart.' })
    else if (paths.length > 1)
      findings.push({ severity: 'warn', code: 'content-same', evidence: 'google-documented', target: paths[0]!, message: `${paths.length} pages say nearly the same: ${paths.slice(0, 3).join(', ')}${paths.length > 3 ? ' and more' : ''}.`, fix: 'Merge them, or give each one something of its own. Many near-copies can count as scaled content abuse.' })
  }
  const thin = own.filter(o => o.words < 40 && o.page.path !== '/' && o.page.blocks.length).map(o => o.page.path)
  if (thin.length)
    findings.push({ severity: 'info', code: 'content-thin', evidence: 'heuristic', target: thin[0]!, message: `${thin.length} page(s) have under 40 words of their own, for example ${thin.slice(0, 3).join(', ')}.`, fix: 'Fine for lists and contact pages. Elsewhere, add what only you can say, or merge the page.' })
  return findings
}

/** Dates and size of the sitemap itself. */
export function checkSitemapDates(dates: Record<string, string>, total: number, now = Date.now()): Finding[] {
  const findings: Finding[] = []
  const entries = Object.entries(dates)
  const bad = entries.filter(([, d]) => !/^\d{4}(?:-\d{2}(?:-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?)?)?$/.test(d) || Number.isNaN(Date.parse(d)))
  const add = (severity: Finding['severity'], code: string, target: string, message: string, fix?: string) => findings.push({ severity, code, evidence: 'google-documented', target, message, fix })
  const path = (loc: string) => URL.canParse(loc) ? canonicalPath(new URL(loc).pathname) : loc
  if (bad.length)
    add('warn', 'sitemap-date-invalid', path(bad[0]![0]), `${bad.length} sitemap date(s) cannot be read, for example "${bad[0]![1]}".`, 'Use a date such as 2026-12-24 or 2026-12-24T10:00:00+05:30.')
  const future = entries.filter(([, d]) => Date.parse(d) > now + DAY)
  if (future.length)
    add('warn', 'sitemap-date-future', path(future[0]![0]), `${future.length} sitemap date(s) are in the future.`)
  if (entries.length >= 10 && new Set(entries.map(([, d]) => d)).size === 1)
    add('warn', 'sitemap-date-same', path(entries[0]![0]), `All ${entries.length} sitemap dates are ${entries[0]![1]}, which looks like the time of the build.`, 'Give each page the day its content last changed, or leave the date out. Google uses the dates only when they are reliable.')
  if (total > 50_000)
    add('error', 'sitemap-too-long', '/sitemap.xml', `One sitemap file holds ${total} addresses. The limit is 50,000.`, 'Split it.')
  return findings
}
