import type { Finding, ImageInfo, PageRecord } from '../runtime/core'
import { isArticle, isShown, nodesOf, readImage } from '../runtime/core'

const AGENT = 'nuxt-ultimate-seo-probe/0.1 (+read-only SEO check)'
/** Enough to read the size of an image without loading all of it. */
const HEAD = 65_536
const HEAVY = 300 * 1024

interface Fact extends ImageInfo { status: number, bytes?: number }
export interface ImageOptions {
  /** Where the pages are read from, and the public address they belong to. */
  origin: string
  site: string
  request?: typeof fetch
  max?: number
  /** False when a missing file proves nothing, as in the folder of a server build. */
  complete?: boolean
}

/** Images a page names as its main picture, for people sharing it and for search engines. */
function pictures(page: PageRecord): string[] {
  const out = [page.meta['og:image']]
  for (const node of nodesOf(page)) {
    const types = [node['@type']].flat().map(String)
    if (!types.some(t => /(?:Article|BlogPosting|WebPage)$/.test(t)))
      continue
    for (const value of [node.image, node.primaryImageOfPage].flat())
      out.push(typeof value === 'string' ? value : value && typeof value === 'object' ? String((value as Record<string, unknown>).url ?? (value as Record<string, unknown>).contentUrl ?? '') : '')
  }
  return [...new Set(out.filter((v): v is string => !!v))]
}

/** Loads the images pages use, and checks what Google and Discover ask of them. */
export async function checkImages(pages: PageRecord[], { origin, site, request = fetch, max = 150, complete = true }: ImageOptions): Promise<Finding[]> {
  const findings: Finding[] = []
  const add = (severity: Finding['severity'], code: string, target: string, message: string, fix?: string, evidence: Finding['evidence'] = 'google-documented') =>
    findings.push({ severity, code, target, message, fix, evidence })
  const own = (src: string, path: string) => {
    if (!src || /^(?:data|blob):/i.test(src) || !URL.canParse(src, site + path))
      return undefined
    const url = new URL(src, site + path)
    return url.origin === site || url.origin === origin ? url.pathname + url.search : undefined
  }
  const shown = pages.filter(isShown)
  const uses = new Map<string, string>()
  /** Images that load only when a reader scrolls to them. */
  const later = new Set<string>()
  const note = (src: string | undefined, page: string) => src !== undefined && !uses.has(src) && uses.set(src, page)
  const home = shown.find(p => p.path === '/') ?? shown[0]
  // The address search results need first, then sharing images, then the rest.
  home?.facts.icons.forEach(i => note(own(i.href, home.path), home.path))
  shown.forEach(p => note(own(p.meta['og:image'] ?? '', p.path), p.path))
  shown.filter(isArticle).forEach(p => pictures(p).forEach(src => note(own(src, p.path), p.path)))
  const eager = new Set(shown.flatMap(p => p.images.filter(i => !i.lazy).map(i => own(i.src, p.path))))
  shown.forEach(p => p.images.forEach((i) => {
    const src = own(i.src, p.path)
    note(src, p.path)
    if (src !== undefined && !eager.has(src))
      later.add(src)
  }))
  const onPage = new Set(shown.flatMap(p => p.images.map(i => own(i.src, p.path))))

  const facts = new Map<string, Fact>()
  const load = async (src: string) => {
    try {
      const response = await request(origin + src, { headers: { 'user-agent': AGENT, 'accept': 'image/avif,image/webp,image/*', 'range': `bytes=0-${HEAD - 1}` }, signal: AbortSignal.timeout(20_000) })
      const body = new Uint8Array(await response.arrayBuffer())
      const total = Number(/\/(\d+)$/.exec(response.headers.get('content-range') ?? '')?.[1])
      facts.set(src, { ...readImage(body), status: response.status, bytes: response.status === 206 ? total || undefined : body.length })
    }
    catch {
      facts.set(src, { type: 'unknown', status: 0 })
    }
  }
  const queue = [...uses.keys()].slice(0, max)
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift())
      await load(next)
  }))
  if (uses.size > max)
    add('info', 'images-limited', [...uses.keys()][max]!, `${uses.size} images are in use and ${max} were checked.`, undefined, 'technical')

  const icons = new Set(home?.facts.icons.map(i => own(i.href, home.path)))
  const failed = (f: Fact) => f.status >= 400 || (f.status > 0 && f.type === 'unknown')
  for (const [src, fact] of facts) {
    const page = uses.get(src)!
    if (icons.has(src))
      continue
    if (fact.status === 0)
      add('warn', 'image-unread', src, `The image ${src} on ${page} could not be loaded.`, undefined, 'technical')
    else if (failed(fact) && (complete || fact.status !== 404))
      add('error', 'image-broken', src, `The image ${src} on ${page} ${fact.status >= 400 ? `returns ${fact.status}` : 'is not an image'}.`, 'Restore the file or correct its address.')
    else if (fact.bytes && fact.bytes > HEAVY && fact.type !== 'svg' && onPage.has(src))
      add(later.has(src) ? 'info' : 'warn', 'image-heavy', src, `The image ${src} on ${page} is ${Math.round(fact.bytes / 1024)} KB.`, 'Save it smaller, or offer smaller copies with srcset. Under 200 KB is a good aim for photos.', 'technical')
  }

  // --- The picture that stands for an article -----------------------------------
  const without: string[] = []
  for (const page of shown.filter(isArticle)) {
    const given = pictures(page)
    if (!given.length) {
      without.push(page.path)
      continue
    }
    if (given.every(g => /(?:^|[/_-])(?:logo|favicon|icon)[\w-]*\.\w+$/i.test(g.split(/[?#]/)[0]!))) {
      add('warn', 'discover-logo', page.path, `${page.path} shares a logo instead of a picture: ${given[0]}.`, 'Use a photo or drawing about the article.')
      continue
    }
    const sizes = given.map((address, i) => {
      const src = own(address, page.path)
      const fact = src === undefined ? undefined : facts.get(src)
      const stated = i === 0 && address === page.meta['og:image'] ? { width: Number(page.meta['og:image:width']), height: Number(page.meta['og:image:height']) } : undefined
      return fact && failed(fact) ? undefined : { width: fact?.width ?? stated?.width, height: fact?.height ?? stated?.height }
    }).filter((s): s is { width: number, height: number } => !!s?.width && !!s.height)
    // Google may take the image from og:image or from structured data, so one good one is enough.
    const large = sizes.filter(s => s.width >= 1200 && s.width * s.height > 300_000)
    if (sizes.length && sizes.length === given.length && !large.length)
      add('warn', 'discover-image-small', page.path, `The largest main image of ${page.path} is ${sizes[0]!.width} x ${sizes[0]!.height}. Google Discover asks for at least 1200 pixels across and more than 300,000 in all.`, 'Name a larger image in og:image or in the article\'s structured data.')
    else if (large.length && !large.some(s => s.width / s.height >= 1.4 && s.width / s.height <= 2))
      add('info', 'discover-image-shape', page.path, `The main image of ${page.path} is ${large[0]!.width} x ${large[0]!.height}. Discover shows 16:9, so Google will crop it.`, 'Keep what matters in the middle, or offer a 16:9 copy.')
  }
  if (without.length)
    add('warn', 'discover-image-missing', without[0]!, `${without.length} article(s) name no main image, for example ${without[0]}.`, 'Add og:image. Google Search, Discover and social sites use it.')

  // --- The icon next to search results --------------------------------------------
  if (home) {
    const listed = home.facts.icons.map(i => ({ ...i, src: own(i.href, home.path) }))
    if (!listed.length) {
      await load('/favicon.ico')
      const fallback = facts.get('/favicon.ico')!
      if (complete && failed(fallback))
        add('warn', 'favicon-missing', home.path, `The home page names no icon, and /favicon.ico ${fallback.status >= 400 ? 'is not there' : 'is not an image'}.`, 'Add <link rel="icon" href="/favicon.png" sizes="96x96">.')
    }
    else {
      const read = listed.map(i => i.src === undefined ? undefined : facts.get(i.src))
      const broken = listed.filter((_, i) => read[i] && failed(read[i]!) && (complete || read[i]!.status !== 404))
      if (broken.length)
        add('warn', 'favicon-broken', broken[0]!.href, `The icon ${broken[0]!.href} cannot be loaded.`)
      const usable = listed.filter((icon, i) => !/svg|webp|avif/.test(icon.type) && !/\.(?:svg|webp|avif)(?:$|[?#])/i.test(icon.href) && !['svg', 'webp', 'avif'].includes(read[i]?.type ?? ''))
      if (!usable.length)
        add('warn', 'favicon-format', listed[0]!.href, `The only site icon is ${listed[0]!.href}. Google's list of icon formats does not include ${/svg/i.test(listed[0]!.href + listed[0]!.type) ? 'SVG' : 'this type'}.`, 'Add a square PNG of 96 x 96 or more beside it.')
      const sized = usable.map(i => i.src === undefined ? undefined : facts.get(i.src)).filter(f => f?.width && f.height)
      if (sized.length && sized.every(f => f!.width !== f!.height))
        add('warn', 'favicon-shape', usable[0]!.href, `The site icon is ${sized[0]!.width} x ${sized[0]!.height}. Google needs a square.`)
      else if (sized.length && sized.length === usable.length && sized.every(f => f!.width! < 48))
        add('info', 'favicon-small', usable[0]!.href, `The largest site icon is ${Math.max(...sized.map(f => f!.width!))} pixels wide. Google recommends more than 48.`)
    }
  }
  return findings
}
