import type { ImageInfo } from './image'
import type { Finding, PageRecord } from './types'
import { canonicalPath, isAbsolute, stripSlash } from './url'

/** Limits from help.pinterest.com, checked 2026-12-23. */
export const PIN_LIMITS = {
  title: 100,
  /** The CSV upload takes 500; the Pin builder takes 800. */
  description: 500,
  bytes: 20 * 1024 * 1024,
  rowsPerFile: 200,
  daysAhead: 30,
  types: ['jpeg', 'png', 'webp', 'bmp', 'tiff'] as ImageInfo['type'][],
} as const

export interface PinDesign {
  title: string
  description: string
  /** Site path or full address. */
  image: string
  board: string
  keywords: string[]
}

export interface PinSource {
  /** Stays the same when the page is renamed. */
  id: string
  path: string
  /** Full address a Pin opens, with its tracking tags. The page's own canonical stays free of them. */
  link: string
  date: string
  /** The Pin for the feed. Missing when the page names no image. */
  main?: PinDesign
  /** Other designs for the same page. They go out by CSV. */
  variants: PinDesign[]
  secondaryBoards: string[]
}

export type PinFields = Record<'image' | 'title' | 'description' | 'board' | 'secondaryBoards' | 'campaign' | 'keywords' | 'variants' | 'date', string>
export const PIN_FIELDS: PinFields = {
  image: 'pinImage',
  title: 'pinTitle',
  description: 'pinDescription',
  board: 'targetBoard',
  secondaryBoards: 'secondaryBoards',
  campaign: 'utmCampaign',
  keywords: 'pinKeywords',
  variants: 'pins',
  date: 'date',
}

const text = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\s+/g, ' ').trim() : ''
const texts = (value: unknown) => (Array.isArray(value) ? value.map(text) : text(value).split(',').map(v => v.trim())).filter(Boolean)
const isoDay = (value: unknown) => {
  const time = value instanceof Date ? value.getTime() : Date.parse(text(value))
  return Number.isNaN(time) ? '' : new Date(time).toISOString().slice(0, 10)
}

export interface Utm { source: string, medium: string }

export interface PinReadOptions {
  /** Public address, with the base path if the site has one. */
  site: string
  utm: Utm | false
  /** End page addresses with a slash. */
  slash?: boolean
  fields?: PinFields
}

/** Full address of a page or file. */
export function onSite(site: string, path: string): string {
  return isAbsolute(path) ? new URL(path, site).href : new URL(site.replace(/\/+$/, '') + (path.startsWith('/') ? path : `/${path}`)).href
}

/** Collects what Pinterest needs from a page's front matter. */
export function readPin(page: { id: string, path: string, title?: string, description?: string, front: Record<string, unknown> }, { site, utm, slash = false, fields = PIN_FIELDS }: PinReadOptions): PinSource {
  const { front } = page
  const get = (key: keyof PinFields) => front[fields[key]]
  const board = text(get('board'))
  const title = text(get('title')) || text(page.title)
  const description = text(get('description')) || text(page.description)
  const keywords = texts(get('keywords')).length ? texts(get('keywords')) : texts(front.tags)
  const image = text(get('image'))
  const variants = (Array.isArray(get('variants')) ? get('variants') as unknown[] : [])
    .filter((v): v is Record<string, unknown> => !!v && typeof v === 'object')
    .map(v => ({
      title: text(v.title) || title,
      description: text(v.description) || description,
      image: text(v.image),
      board: text(v.board) || board,
      keywords: texts(v.keywords).length ? texts(v.keywords) : keywords,
    }))
  const path = stripSlash(canonicalPath(page.path))
  const url = new URL(onSite(site, slash && path !== '/' ? `${path}/` : path))
  if (utm) {
    url.searchParams.set('utm_source', utm.source)
    url.searchParams.set('utm_medium', utm.medium)
    url.searchParams.set('utm_campaign', text(get('campaign')) || path.split('/').filter(Boolean).pop() || 'home')
  }
  return {
    id: page.id,
    path,
    link: url.href,
    date: isoDay(get('date')),
    ...(image ? { main: { title, description, image, board, keywords } } : {}),
    variants,
    secondaryBoards: texts(get('secondaryBoards')).filter(b => b !== board),
  }
}

/** Pinterest's own Save page. It needs no script on your site. */
export function pinSaveUrl(options: { url: string, media: string, description: string }): string {
  return `https://www.pinterest.com/pin/create/button/?${new URLSearchParams(options)}`
}

export function boardSlug(board: string): string {
  return board.normalize('NFC').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-+|-+$/g, '')
}

// eslint-disable-next-line no-control-regex
const xml = (value: string) => value.replace(/[\u0000-\u0008\v\f\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

export interface FeedOptions {
  site: string
  name: string
  board: string
  /** Where the feed lives, for example `/pinterest/perfume-layering.xml`. */
  self: string
}

/**
 * RSS 2.0 for Pinterest auto-publish. Pinterest reads only the standard tags, and
 * may make a Pin from every image in an item, so each item has exactly one.
 */
export function boardFeed(pins: PinSource[], { site, name, board, self }: FeedOptions): string {
  const items = pins.map((pin) => {
    const design = pin.main!
    const image = onSite(site, design.image)
    return `<item><title>${xml(cut(design.title, PIN_LIMITS.title))}</title><link>${xml(pin.link)}</link>`
      + `<guid isPermaLink="false">${xml(`${pin.id}#${boardSlug(board)}`)}</guid>`
      + `<description>${xml(cut(design.description, PIN_LIMITS.description))}</description>`
      + `${pin.date ? `<pubDate>${new Date(pin.date).toUTCString()}</pubDate>` : ''}`
      + `<media:content url="${xml(image)}" medium="image"/></item>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom"><channel>`
    + `<title>${xml(`${name}: ${board}`)}</title><link>${xml(onSite(site, '/'))}</link><description>${xml(`Pins for the ${board} board`)}</description>`
    + `<atom:link href="${xml(onSite(site, self))}" rel="self" type="application/rss+xml"/>\n${items.join('\n')}\n</channel></rss>\n`
}

/** Shortens at a word, never inside a character pair. */
function cut(value: string, limit: number): string {
  const letters = [...value]
  if (letters.length <= limit)
    return value
  const short = letters.slice(0, limit - 1).join('')
  return `${short.slice(0, Math.max(short.lastIndexOf(' '), limit / 2)).trimEnd()}…`
}

export interface FeedPlan { board: string, slug: string, pins: PinSource[] }

export interface FeedPlanOptions {
  from: string
  secondaryBoards?: boolean
  today?: string
  boards?: string[]
  /** Keys of Pins that are already on Pinterest. */
  done?: ReadonlySet<string>
}

/** Groups pages by board. Pages older than `from` stay out, so an archive cannot flood a board. */
export function planFeeds(pins: PinSource[], { from, secondaryBoards = false, today = '9999-12-31', boards = [], done }: FeedPlanOptions): FeedPlan[] {
  // A known board keeps a feed while it waits for its first page, so it can be connected early.
  const feeds = new Map<string, FeedPlan>(boards.map(board => [boardSlug(board), { board, slug: boardSlug(board), pins: [] }]))
  feeds.delete('')
  for (const pin of pins) {
    if (!pin.main?.board || done?.has(pinKey(pin.id, pin.main)) || (from !== 'all' && (!pin.date || pin.date < from)) || pin.date > today)
      continue
    for (const board of [pin.main.board, ...secondaryBoards ? pin.secondaryBoards : []]) {
      const slug = boardSlug(board)
      if (!slug)
        continue
      const feed = feeds.get(slug) ?? { board, slug, pins: [] }
      feed.pins.push(pin)
      feeds.set(slug, feed)
    }
  }
  for (const feed of feeds.values())
    feed.pins.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : a.path < b.path ? -1 : 1)
  return [...feeds.values()].sort((a, b) => a.slug < b.slug ? -1 : 1)
}

export interface PinImageFact extends ImageInfo {
  /** False when the file is missing. Left out for images on other sites. */
  found?: boolean
  bytes?: number
  hash?: string
}

export interface PinCheckOptions {
  images?: Map<string, PinImageFact>
  /** Boards that exist. Anything else is reported as a likely typo. */
  boards?: string[]
  feeds?: boolean
  /** The images were asked for over the web, so a missing one is certain. */
  live?: boolean
}

/** Looks for problems that stop a Pin working or waste it. */
export function checkPins(pins: PinSource[], { images = new Map(), boards = [], feeds = false, live = false }: PinCheckOptions = {}): Finding[] {
  const findings: Finding[] = []
  const add = (severity: Finding['severity'], code: string, target: string, message: string, fix?: string, evidence: Finding['evidence'] = 'pinterest-documented') =>
    findings.push({ severity, code, target, message, fix, evidence })
  const list = (paths: string[]) => paths.slice(0, 3).join(', ') + (paths.length > 3 ? ` and ${paths.length - 3} more` : '')

  // Pages without a date, such as About or Contact, are not meant to be pinned.
  const without = pins.filter(p => !p.main && p.date).map(p => p.path)
  if (without.length)
    add('warn', 'pin-image-missing', without[0]!, `${without.length} page(s) have no Pin image: ${list(without)}.`, 'Add a vertical 1000 x 1500 image to the front matter.', 'heuristic')

  const used = new Map<string, Set<string>>()
  const sameFile = new Map<string, Set<string>>()
  const known = new Map(boards.map(b => [boardSlug(b), b]))
  const spellings = new Map<string, Set<string>>()
  for (const pin of pins) {
    for (const design of [...pin.main ? [pin.main] : [], ...pin.variants]) {
      const { path } = pin
      if (!design.image) {
        add('error', 'pin-variant-image', path, `${path} has a Pin variant without an image.`)
        continue
      }
      if (!design.board)
        add(feeds ? 'warn' : 'info', 'pin-board-missing', path, `${path} has a Pin without a board, so it cannot be published automatically.`)
      else
        spellings.set(boardSlug(design.board), (spellings.get(boardSlug(design.board)) ?? new Set()).add(design.board))
      if (design.board && known.size && !known.has(boardSlug(design.board.split('/')[0]!)))
        add('error', 'pin-board-unknown', path, `${path} uses the board "${design.board}", which is not in pinterest.boards.`, 'Fix the spelling. An upload with an unknown board creates a new one.')
      const title = [...design.title].length
      const description = [...design.description].length
      if (!title)
        add('error', 'pin-title-missing', path, `${path} has a Pin without a title.`)
      else if (title > PIN_LIMITS.title)
        add('warn', 'pin-title-long', path, `${path} has a Pin title of ${title} characters; Pinterest allows ${PIN_LIMITS.title}.`)
      if (!description)
        add('warn', 'pin-description-missing', path, `${path} has a Pin without a description. Pinterest uses it to decide who sees the Pin.`)
      else if (description > PIN_LIMITS.description)
        add('warn', 'pin-description-long', path, `${path} has a Pin description of ${description} characters; uploads allow ${PIN_LIMITS.description}.`)

      const key = design.image.split(/[?#]/, 1)[0]!
      used.set(key, (used.get(key) ?? new Set()).add(path))
      const fact = images.get(design.image)
      if (!fact)
        continue
      if (fact.found === false) {
        add(live ? 'error' : 'warn', 'pin-image-not-found', path, `${path} names a Pin image that ${live ? 'does not load' : 'is not in the public folder'}: ${design.image}.`)
        continue
      }
      if (fact.hash)
        sameFile.set(fact.hash, (sameFile.get(fact.hash) ?? new Set()).add(key))
      if (fact.type !== 'unknown' && !PIN_LIMITS.types.includes(fact.type))
        add('error', 'pin-image-type', path, `${path} uses a ${fact.type.toUpperCase()} Pin image, which Pinterest does not accept.`, 'Use JPEG or PNG.')
      if (fact.bytes && fact.bytes > PIN_LIMITS.bytes)
        add('error', 'pin-image-heavy', path, `${path} has a Pin image of ${Math.round(fact.bytes / 1024 / 1024)} MB; the limit is 20 MB.`)
      if (fact.width && fact.height) {
        const size = `${fact.width} x ${fact.height}`
        const ratio = fact.width / fact.height
        if (ratio > 0.70)
          add('warn', 'pin-image-ratio', path, `${path} has a Pin image of ${size}. Pinterest recommends 2:3, such as 1000 x 1500; wider images take less room in the feed.`)
        else if (ratio < 0.63)
          add('warn', 'pin-image-ratio', path, `${path} has a Pin image of ${size}. Images taller than 2:3 may be cut off in the feed.`)
        if (fact.width < 600)
          add('warn', 'pin-image-small', path, `${path} has a Pin image only ${fact.width} pixels wide. Pinterest suggests 1000.`)
      }
    }
  }
  for (const [image, paths] of used) {
    if (paths.size > 1)
      add('warn', 'pin-image-shared', [...paths][0]!, `${paths.size} pages use the same Pin image (${image}): ${list([...paths])}.`, 'Give each page its own image. Repeated images can look like spam.', 'heuristic')
  }
  for (const files of sameFile.values()) {
    if (files.size > 1)
      add('warn', 'pin-image-copy', [...files][0]!, `These Pin images are identical copies: ${list([...files])}.`, 'A copy under a new name is not a new design.', 'heuristic')
  }
  for (const names of spellings.values()) {
    if (names.size > 1)
      add('warn', 'pin-board-spelling', [...names][0]!, `One board is written in different ways: ${[...names].map(n => `"${n}"`).join(', ')}.`)
  }
  return findings
}

/** Checks what a visitor or Pinterest finds on the finished page. */
export function checkPinPages(pages: PageRecord[]): Finding[] {
  const findings: Finding[] = []
  const add = (severity: Finding['severity'], code: string, target: string, message: string, fix?: string) =>
    findings.push({ severity, code, target, message, fix, evidence: 'pinterest-documented' })
  for (const page of pages.filter(p => p.status === 200 && !p.redirectedTo)) {
    const { path, meta } = page
    if (/\bnopin\b/i.test(meta.pinterest ?? ''))
      add('error', 'pin-page-blocked', path, `${path} tells Pinterest not to save anything from it.`, 'Remove the <meta name="pinterest" content="nopin"> tag.')
    const article = page.jsonLd.some(b => b.types.some(t => /(?:Article|BlogPosting)$/.test(t)))
    if (!article && !/^(?:article|blog)$/i.test(meta['og:type'] ?? ''))
      continue
    const missing = ['og:title', 'og:description'].filter(k => !meta[k])
    if (!/^(?:article|blog)$/i.test(meta['og:type'] ?? ''))
      missing.unshift('og:type "article"')
    if (missing.length)
      add('warn', 'pin-rich', path, `${path} cannot be an article Rich Pin: it lacks ${missing.join(', ')}.`)
    if (page.images.length && page.images.every(i => i.nopin))
      add('warn', 'pin-nothing-to-save', path, `Every image on ${path} is marked nopin, so readers have nothing to save.`, 'Leave your Pin image without data-pin-nopin.')
  }
  return findings
}

/** One line per Pin ever exported. Commit the file so no Pin goes out twice. */
export interface PinLedger { version: 1, pins: { key: string, path: string, date: string }[] }

export interface ScheduledPin { key: string, path: string, publish: string, design: PinDesign, link: string }

export interface ScheduleOptions {
  /** First day, as YYYY-MM-DD. */
  start: string
  days?: number
  /** Posting times in UTC, as HH:MM. One Pin per time and day. */
  times?: string[]
  /** Days to wait before the same page is pinned again. */
  gapDays?: number
  ledger?: PinLedger
  /** Ids of pages whose main Pin the board feeds publish. Those stay out of the file. */
  inFeed?: ReadonlySet<string>
  /** Boards you have. An upload would create any other board. */
  boards?: string[]
}

/** Identifies a design: the same image for the same page is the same Pin. */
export const pinKey = (id: string, design: PinDesign) => `${id}|${design.image.split(/[?#]/, 1)[0]}`

const DAY = 86_400_000

export function schedulePins(pins: PinSource[], options: ScheduleOptions): { rows: ScheduledPin[], waiting: number, skipped: { path: string, reason: string }[] } {
  const { start, days = PIN_LIMITS.daysAhead, times = ['18:00'], gapDays = 7, ledger, inFeed, boards = [] } = options
  const known = new Set(boards.map(boardSlug))
  const first = Date.parse(`${start}T00:00:00Z`)
  if (Number.isNaN(first))
    throw new Error(`"${start}" is not a date. Use YYYY-MM-DD.`)
  const slots = [...new Set(times)].sort()
  if (!slots.length || slots.some(t => !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)))
    throw new Error('Posting times must look like 09:00, in UTC.')
  const done = new Set(ledger?.pins.map(p => p.key))
  const last = new Map<string, number>()
  ledger?.pins.forEach(p => last.set(p.path, Math.max(last.get(p.path) ?? -Infinity, Date.parse(p.date.slice(0, 10)))))

  const skipped: { path: string, reason: string }[] = []
  const queue: { pin: PinSource, design: PinDesign, key: string, round: number }[] = []
  const seen = new Set<string>()
  for (const pin of pins) {
    const fed = inFeed?.has(pin.id) ?? false
    if (fed && pin.date)
      last.set(pin.path, Math.max(last.get(pin.path) ?? -Infinity, Date.parse(pin.date)))
    const designs = [...pin.main && !fed ? [pin.main] : [], ...pin.variants]
    let round = fed ? 1 : 0
    for (const design of designs) {
      const key = pinKey(pin.id, design)
      if (done.has(key))
        continue
      const problem = !design.image ? 'no image' : !design.board ? 'no board' : known.size && !known.has(boardSlug(design.board.split('/')[0]!)) ? `the board "${design.board}" is not in pinterest.boards` : !design.title ? 'no title' : seen.has(key) ? 'the same image is listed twice' : [...design.title].length > PIN_LIMITS.title ? `title over ${PIN_LIMITS.title} characters` : [...design.description].length > PIN_LIMITS.description ? `description over ${PIN_LIMITS.description} characters` : ''
      if (problem) {
        skipped.push({ path: pin.path, reason: problem })
        continue
      }
      seen.add(key)
      queue.push({ pin, design, key, round: round++ })
    }
  }
  // Every page gets its first Pin before any page gets its second. Newest first.
  queue.sort((a, b) => a.round - b.round || (a.pin.date < b.pin.date ? 1 : a.pin.date > b.pin.date ? -1 : a.pin.path < b.pin.path ? -1 : 1))

  const rows: ScheduledPin[] = []
  for (let day = 0; day < Math.min(days, PIN_LIMITS.daysAhead) && queue.length; day++) {
    const time = first + day * DAY
    for (const slot of slots) {
      const at = queue.findIndex(q => time - (last.get(q.pin.path) ?? -Infinity) >= gapDays * DAY)
      if (at < 0)
        break
      const [{ pin, design, key }] = queue.splice(at, 1) as [typeof queue[number]]
      last.set(pin.path, time)
      rows.push({ key, path: pin.path, publish: `${new Date(time).toISOString().slice(0, 10)}T${slot}:00`, design, link: pin.link })
    }
  }
  return { rows, waiting: queue.length, skipped }
}

/** Rows for Pinterest's "Bulk create Pins" upload, in Pinterest's column order. */
export function pinCsvRows(rows: ScheduledPin[], site: string): string[][] {
  return [
    ['Title', 'Media URL', 'Pinterest board', 'Thumbnail', 'Description', 'Link', 'Publish date', 'Keywords'],
    ...rows.map(r => [r.design.title, onSite(site, r.design.image), r.design.board, '', r.design.description, r.link, r.publish, r.design.keywords.join(', ')]),
  ]
}

/** Public file for a Pin image, or undefined when it is on another site. */
export function pinImagePath(image: string, site: string): string | undefined {
  if (!isAbsolute(image))
    return decodeSafe(new URL(image, 'https://x.invalid').pathname)
  try {
    const url = new URL(image)
    const home = new URL(site)
    const base = stripSlash(home.pathname)
    if (url.origin !== home.origin)
      return undefined
    return decodeSafe(base !== '/' && url.pathname.startsWith(`${base}/`) ? url.pathname.slice(base.length) : url.pathname)
  }
  catch {
    return undefined
  }
}

function decodeSafe(path: string): string {
  try {
    return decodeURIComponent(path)
  }
  catch {
    return path
  }
}

/** Takes the code from a pasted `p:domain_verify` tag, or the code on its own. */
export function readVerifyCode(value: string): string {
  const code = (/content\s*=\s*["']([^"']*)["']/i.exec(value)?.[1] ?? value).trim()
  if (!/^[\w-]{8,128}$/.test(code))
    throw new Error('pinterest.verify should hold the code from Pinterest\'s p:domain_verify tag.')
  return code
}
