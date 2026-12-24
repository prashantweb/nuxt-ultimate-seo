import type { Finding, PageRecord } from '../runtime/core'
import { gunzipSync } from 'node:zlib'
import { auditPages, canonicalPath, checkGuidelines, checkSchema, checkSitemapDates, checkSpeed, guardCrawlers, hasNoindex, isAllowed, parseRobots, readPage, readSitemap, stripSlash } from '../runtime/core'
import { isInside, readAddress } from './address'
import { checkImages } from './images'

export interface ProbeOptions {
  max?: number
  concurrency?: number
  timeout?: number
  /** Public address of the site, when `input` is a preview or local copy of it. */
  site?: string
  /** Your own affiliate hosts or paths. */
  affiliates?: string[]
  /** Set to false to skip loading images. */
  images?: boolean
  fetch?: typeof fetch
}

interface Reply { status: number, headers: Record<string, string>, body: string, location?: string }

const AGENT = 'nuxt-ultimate-seo-probe/0.1 (+read-only SEO check)'
const GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
const MAX_BODY = 5 * 1024 * 1024
const MAX_SITEMAPS = 50
const LOCAL = /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\]|.+\.(?:localhost|test))$/
const PREVIEW = /\.(?:pages\.dev|workers\.dev|vercel\.app|netlify\.app)$/

/** Reads a live site with GET requests only. An address with a path means the site under that path. */
export async function probeSite(input: string, options: ProbeOptions = {}): Promise<{ findings: Finding[], pages: PageRecord[], listed: number, address: string, site: string }> {
  const { max = 200, concurrency = 4, timeout = 15_000, affiliates, images = true, fetch: request = fetch } = options
  const { origin, base } = readAddress(input)
  const home = base || '/'
  const findings: Finding[] = []
  const add = (severity: Finding['severity'], code: string, target: string, message: string, fix?: string, evidence: Finding['evidence'] = 'google-documented') =>
    findings.push({ severity, code, target, message, fix, evidence })

  async function get(url: string, agent = AGENT): Promise<Reply> {
    const response = await request(url, { redirect: 'manual', headers: { 'user-agent': agent, 'accept': 'text/html,application/xml;q=0.9,*/*;q=0.8' }, signal: AbortSignal.timeout(timeout) })
    const bytes = new Uint8Array(await response.arrayBuffer())
    const zipped = bytes[0] === 0x1F && bytes[1] === 0x8B
    const body = bytes.length > MAX_BODY ? '' : new TextDecoder().decode(zipped ? gunzipSync(bytes, { maxOutputLength: MAX_BODY * 10 }) : bytes)
    return { status: response.status, headers: Object.fromEntries(response.headers), body, location: response.headers.get('location') ?? undefined }
  }

  // A preview or local copy names the public site in its sitemap and canonicals.
  // Read it as that site, while only ever requesting the copy.
  const { hostname } = new URL(origin)
  const first = await get(origin + home)
  let site = origin
  if (options.site) {
    site = new URL(/^https?:\/\//i.test(options.site) ? options.site : `https://${options.site}`).origin
  }
  else if (LOCAL.test(hostname) || PREVIEW.test(hostname)) {
    const declared = readPage(first.body, { url: origin + home }).canonicals[0]
    if (declared && URL.canParse(declared))
      site = new URL(declared).origin
  }
  const copy = site !== origin
  if (copy)
    add('info', 'copy-of-site', '/', `This is a copy of ${site}, so its addresses were checked as if they were on that site.`, undefined, 'technical')
  // Copies are often hidden with a header. That is right, and not a page error.
  const hidden = copy && hasNoindex(first.headers['x-robots-tag'] ?? '')
  if (hidden)
    add('info', 'copy-hidden', '/', 'This copy is hidden from search with X-Robots-Tag, as it should be.')
  else if (copy && !LOCAL.test(hostname))
    add('warn', 'copy-indexable', '/', 'This copy is public and not hidden from search.', 'Send "X-Robots-Tag: noindex" on preview addresses.')
  const pageHeaders = (headers: Record<string, string>) => hidden ? { ...headers, 'x-robots-tag': '' } : headers
  const local = (address: string) => {
    const url = new URL(address, origin)
    return copy && url.origin === site ? new URL(`${url.pathname}${url.search}`, origin) : url
  }

  /** Follows redirects on this host, as crawlers do. */
  async function follow(path: string): Promise<Reply & { path: string }> {
    let at = path
    let reply = await get(origin + at)
    for (let hop = 0; hop < 5 && reply.location && reply.status >= 300 && reply.status < 400; hop++) {
      const next = local(new URL(reply.location, origin + at).href)
      if (next.origin !== origin)
        break
      at = next.pathname + next.search
      reply = await get(origin + at)
    }
    return { ...reply, path: at }
  }
  // Without a first page there is nothing to judge, and silence would look like a pass.
  const start = await follow(home)
  // The top of the host may only point to a Nuxt app that lives under a path.
  const app = !base && start.path !== home && start.status === 200 ? stripSlash(canonicalPath(/\bbaseURL:"(\/[^"]*)"/.exec(start.body)?.[1] ?? '/')) : '/'
  if (app !== '/' && isInside(stripSlash(canonicalPath(start.path.split('?', 1)[0]!)), app))
    return probeSite(origin + app, options)
  if (start.status !== 200)
    add('error', 'start-unavailable', home, `The first page ${origin}${home} ${start.location ? `redirects to ${start.location}` : `returns ${start.status}`}, so the site could not be read from there.`, 'Check the address. If the site lives under a path, include it, for example https://example.com/shop.', 'technical')

  // robots.txt
  let sitemaps: string[] = []
  // It always sits at the top of the host, whatever path the site uses.
  const robots = await follow('/robots.txt')
  const robotsText = robots.status === 200 && !/^\s*</.test(robots.body) ? robots.body : ''
  if (robots.status >= 500 || robots.status === 429)
    add('error', 'robots-unavailable', '/robots.txt', `robots.txt returns ${robots.status}. Google stops crawling a site when this lasts.`)
  else if (robots.status === 200 && !robotsText && robots.body.trim())
    add('warn', 'robots-is-html', '/robots.txt', 'robots.txt returns a web page instead of text.')
  if (robotsText)
    sitemaps = parseRobots(robotsText).sitemaps

  // Sitemaps
  const queue = sitemaps.length ? [...sitemaps] : [`${origin}${base}/sitemap.xml`]
  const seen = new Set<string>()
  const listed = new Set<string>()
  const dates: Record<string, string> = {}
  let longest = 0
  while (queue.length && seen.size < MAX_SITEMAPS) {
    const url = local(queue.shift()!)
    if (seen.has(url.href) || url.origin !== origin)
      continue
    seen.add(url.href)
    let reply = await get(url.href)
    if (reply.location && reply.status < 400) {
      const target = local(new URL(reply.location, url).href)
      if (target.origin === origin)
        reply = await get(target.href)
    }
    // Without a word in robots.txt this address was only a guess.
    if (reply.status === 404 && !sitemaps.length)
      continue
    if (reply.status !== 200) {
      add('error', 'sitemap-unavailable', url.pathname, `The sitemap ${url.pathname} returns ${reply.status}.`)
      continue
    }
    const { index, locs, dates: found } = readSitemap(reply.body)
    if (index) {
      queue.push(...locs)
      continue
    }
    Object.assign(dates, found)
    longest = Math.max(longest, locs.length)
    for (const loc of locs) {
      try {
        const page = new URL(new URL(loc).origin === site ? local(loc) : loc)
        if (page.origin === origin) {
          if (isInside(canonicalPath(page.pathname), base))
            listed.add(canonicalPath(page.pathname))
        }
        else {
          add('warn', 'sitemap-other-host', loc, `The sitemap lists an address on another host: ${loc}.`)
        }
      }
      catch {
        add('error', 'sitemap-bad-url', loc, `The sitemap has an entry that is not a full address: ${loc}.`)
      }
    }
  }
  findings.push(...checkSitemapDates(dates, longest))
  if (!listed.size)
    add('warn', 'sitemap-empty', '/sitemap.xml', 'No pages were found in a sitemap, so links were followed from the home page.')

  // Pages, each with its other slash form
  // A home page may only point to another one, for example the visitor's language.
  const landing = canonicalPath(start.path.split('?', 1)[0]!)
  const paths = [...new Set([home, ...(start.status === 200 && isInside(landing, base) && stripSlash(landing) !== home ? [landing] : []), ...listed])].slice(0, max)
  const queued = new Set(paths)
  const files = new Set<string>()
  const rules = parseRobots(robotsText)
  const pages: PageRecord[] = []
  const doubles: { path: string, selfCanonical: boolean }[] = []
  const temporary: string[] = []
  let assets: string[] = []
  await pool(paths, concurrency, async (path) => {
    try {
      const reply = await get(origin + path)
      // A link may lead to a file. Only web pages are read.
      if (!listed.has(path) && path !== home && reply.status === 200 && !/html/i.test(reply.headers['content-type'] ?? 'html') && !/^\s*<(?:!doctype html|html|head|title)/i.test(reply.body)) {
        files.add(path)
        return
      }
      const page = readPage(reply.status === 200 ? reply.body : '', { url: site + path, status: reply.status, headers: pageHeaders(reply.headers), redirectedTo: reply.status >= 300 && reply.status < 400 ? reply.location : undefined })
      pages.push(page)
      // A sitemap may list addresses that redirect. Read the page behind them too.
      if (page.redirectedTo && URL.canParse(page.redirectedTo, origin + path)) {
        const behind = local(new URL(page.redirectedTo, origin + path).href)
        const to = canonicalPath(behind.pathname)
        if (behind.origin === origin && isInside(to, base) && !queued.has(to) && paths.length < max * 2) {
          queued.add(to)
          paths.push(to)
        }
      }
      // Sitemaps are often incomplete, so linked pages are read as well.
      for (const link of page.links.map(canonicalPath)) {
        if (paths.length < max && !queued.has(link) && isInside(link, base) && !/\.[a-z\d]{2,5}$/i.test(link) && isAllowed(rules, 'Googlebot', link).allowed) {
          queued.add(link)
          paths.push(link)
        }
      }
      if (path === home)
        assets = [...reply.body.matchAll(/(?:src|href)="(\/[^"?]+\.(?:js|css))/g)].map(m => m[1]!).slice(0, 20)
      if (path === home || reply.status !== 200)
        return
      const twin = path.endsWith('/') ? stripSlash(path) : `${path}/`
      const other = await get(origin + twin)
      if (other.status === 200) {
        const record = readPage(other.body, { url: site + twin })
        const canonical = record.canonicals[0]
        doubles.push({ path: twin, selfCanonical: !!canonical && canonicalPath(new URL(canonical, site).pathname) === twin })
      }
      else if (other.status === 302 || other.status === 307) {
        temporary.push(twin)
      }
    }
    catch (error) {
      add('error', 'page-unreachable', path, `${path} could not be read: ${(error as Error).message}.`, undefined, 'technical')
    }
  })
  pages.sort((a, b) => a.path < b.path ? -1 : 1)
  if (robotsText)
    findings.push(...guardCrawlers(robotsText, paths, assets))
  if (doubles.length) {
    const self = doubles.filter(d => d.selfCanonical)
    add('warn', 'slash-duplicate', doubles[0]!.path, `${doubles.length} page(s) also load at their other slash form without a redirect, for example ${doubles[0]!.path}.${self.length ? ` ${self.length} of those copies name themselves as canonical.` : ''}`, 'Set ultimateSeo.trailingSlash to "strip" or "add".')
  }
  if (temporary.length)
    add('info', 'slash-temporary', temporary[0]!, `${temporary.length} slash redirect(s) are temporary (302 or 307), for example ${temporary[0]}. Google follows them; a 301 is a stronger signal.`)
  findings.push(...auditPages({ site, pages, sitemap: [...listed] }))
  if (listed.size) {
    // For a listed address that redirects, the sitemap finding already names the final one.
    const behind = new Set(pages.filter(p => p.redirectedTo && listed.has(p.path) && URL.canParse(p.redirectedTo, origin + p.path)).map(p => canonicalPath(new URL(p.redirectedTo!, origin + p.path).pathname)))
    const unlisted = pages.filter(p => !behind.has(p.path) && p.status === 200 && !p.redirectedTo && !listed.has(p.path) && !p.robots.some(hasNoindex) && (!p.canonicals[0] || (URL.canParse(p.canonicals[0], site) && canonicalPath(new URL(p.canonicals[0], site).pathname) === p.path)) && p.path !== home && ![...listed].some(l => stripSlash(l) === stripSlash(p.path)))
    if (unlisted.length)
      add('warn', 'sitemap-incomplete', unlisted[0]!.path, `${unlisted.length} page(s) are linked and can appear in search, but the sitemap does not list them, for example ${unlisted[0]!.path}.`, 'Add them to the sitemap, or mark them noindex if they are not meant for search.')
  }

  // Links to pages that do not load. Those missing from the sitemap have not been read yet.
  const linkedFrom = new Map<string, string[]>()
  for (const page of pages) {
    for (const link of new Set(page.links.map(canonicalPath))) {
      if (isInside(link, base))
        linkedFrom.set(link, [...linkedFrom.get(link) ?? [], page.path])
    }
  }
  const statuses = new Map([...pages.map(p => [p.path, p.status] as const), ...[...files].map(f => [f, 200] as const)])
  const unread = [...linkedFrom.keys()].filter(link => !statuses.has(link))
  await pool(unread.slice(0, max), concurrency, async (link) => {
    // A failed request is told apart from a page that answers with an error.
    statuses.set(link, await get(origin + link).then(r => r.status, () => 0))
  })
  if (unread.length > max)
    add('info', 'links-limited', unread[max]!, `${unread.length} linked addresses were not read as pages, and ${max} of them were checked. Raise --max to check them all.`, undefined, 'technical')
  for (const [link, from] of [...linkedFrom].sort((a, b) => a[0] < b[0] ? -1 : 1)) {
    const status = statuses.get(link)
    const where = `${from[0]}${from.length > 1 ? ` and ${from.length - 1} more` : ''}`
    if (status === 0)
      add('error', 'page-unreachable', link, `${link} is linked from ${where} but could not be read.`, undefined, 'technical')
    else if (status && status >= 500)
      add('error', 'link-error', link, `${link} returns ${status}. It is linked from ${where}.`, 'Fix the page.')
    else if (status === 404 || status === 410)
      add('warn', 'link-broken', link, `${link} returns ${status}, but it is linked from ${where}.`, 'Change or remove the link, or redirect the address.')
  }

  findings.push(...checkSchema(pages, { site }))
  findings.push(...checkSpeed(pages))
  findings.push(...checkGuidelines(pages, { site, affiliates }))
  if (images)
    findings.push(...await checkImages(pages, { origin, site, request }))
  if (listed.size > max)
    add('info', 'pages-limited', '/sitemap.xml', `The sitemap lists ${listed.size} pages and ${max} were read. Raise --max to read them all.`, undefined, 'technical')

  // Page 2 of a list holds other items than page 1, so it needs its own canonical.
  const numbered = [...new Set(pages.flatMap(p => p.pagination))].filter(p => !/[?&](?:page|p)=[01](?:&|$)/i.test(p)).slice(0, 5)
  for (const address of numbered) {
    const reply = await get(origin + address)
    const canonical = reply.status === 200 ? readPage(reply.body, { url: site + address }).canonicals[0] : undefined
    if (!canonical || !URL.canParse(canonical, site + address))
      continue
    const url = new URL(canonical, site + address)
    if (url.origin === site && stripSlash(url.pathname) === stripSlash(new URL(address, site).pathname) && !url.search)
      add('warn', 'pagination-canonical', address, `${address} names the first page of its list as canonical, so Google may skip what only it links to.`, 'Give each numbered page its own address as canonical.')
  }

  // Site-wide behaviour
  const missing = `${base}/ultimate-seo-check-${Math.random().toString(36).slice(2, 10)}`
  const unknown = await get(origin + missing)
  if (unknown.status === 200)
    add('error', 'soft-404-site', missing, 'An address that does not exist returns 200.', 'Return status 404 for unknown pages.')
  else if (unknown.status >= 300 && unknown.status < 400)
    add('warn', 'missing-page-redirects', missing, `An address that does not exist redirects to ${unknown.location}.`, 'Return status 404 instead.')
  else if (unknown.status >= 500)
    add('error', 'missing-page-error', missing, `An address that does not exist returns ${unknown.status}.`)

  const tracked = readPage((await get(`${origin}${home}?utm_source=probe`)).body, { url: origin + home })
  if (tracked.canonicals.some(c => c.includes('utm_source')))
    add('error', 'canonical-tracking', '/', 'Tracking parameters end up in the canonical address.')

  // Everyone should end up on https, whatever they type.
  if (origin.startsWith('https:') && !copy && !LOCAL.test(hostname)) {
    const open = await get(`http://${hostname}${home}`).catch(() => undefined)
    if (open && open.status === 200)
      add('warn', 'http-open', home, `http://${hostname}${home} opens without moving to https.`, 'Redirect http to https with a 301.')
  }

  const asGoogle = await get(origin + home, GOOGLEBOT)
  if (first.status === 200 && asGoogle.status !== 200)
    add('warn', 'googlebot-treated-differently', '/', `The home page returns ${asGoogle.status} to a request that calls itself Googlebot. Firewalls often block fakes and let the real one in, so confirm with URL Inspection in Search Console.`, undefined, 'technical')

  return { findings, pages, listed: listed.size, address: origin + base, site }
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  // Work may add items, so start another round while there are any left.
  while (next < items.length) {
    await Promise.all(Array.from({ length: Math.max(1, Math.min(size, items.length - next)) }, async () => {
      while (next < items.length)
        await work(items[next++]!)
    }))
  }
}
