import type { Finding, PinSource, RedirectRule } from '../runtime/core'
import type { H3Event } from 'h3'
import { createError, defineEventHandler, getQuery, readRawBody, setResponseHeaders } from 'h3'
import { auditPages, checkGuidelines, checkPinPages, checkSchema, checkSpeed, createMatcher, readPage, scoreContent, sortFindings, trace } from '../runtime/core'
import { page } from './page'

export const PANEL = '/__ultimate-seo'
const MAX_PAGE = 10 * 1024 * 1024

export interface PanelState {
  version: string
  base: string
  findings: Finding[]
  pages: { path: string, title: string, file: string, keyphrases: string[], pinned: boolean }[]
  rules: RedirectRule[]
  notFound: boolean
  /** Opens the 404 log while developing. */
  key: string
  pinterest?: { site: string, pins: PinSource[], feeds: { board: string, url: string, count: number }[], published: string[] }
}

/** Reads one page as the server sent it. The browser fetches it, so this never opens an address itself. */
export function inspect(html: string, path: string, keyphrases: string[], origin: string) {
  const first = readPage(html, { url: origin + path })
  // In development the canonical already names the public site. Judge the page as if it were there.
  const canonical = first.canonicals[0]
  const site = canonical && URL.canParse(canonical) ? new URL(canonical).origin : origin
  const record = readPage(html, { url: site + path })
  const findings = sortFindings([
    ...auditPages({ site, pages: [record] }),
    ...checkSchema([record], { site }),
    ...checkSpeed([record]),
    ...checkGuidelines([record], { site }),
    ...checkPinPages([record]),
  ])
  return {
    path: record.path,
    site,
    title: record.title,
    description: record.description,
    canonicals: record.canonicals,
    robots: record.robots,
    image: record.meta['og:image'] ?? '',
    headings: record.blocks.filter(b => /^h[1-6]$/.test(b.tag)).map(b => ({ level: Number(b.tag[1]), text: b.text })),
    schema: [...new Set(record.jsonLd.flatMap(b => b.types))],
    links: record.links.length,
    images: record.images.length,
    findings,
    advice: scoreContent(record, keyphrases),
  }
}

/** True for a request from this computer that also asked for this computer by name. */
export function isLocal(address: string | undefined, host: string | undefined): boolean {
  if (!address || !/^(?:::1|(?:::ffff:)?127(?:\.\d{1,3}){3})$/i.test(address))
    return false
  // Another site can point its own name at 127.0.0.1, so the name matters too.
  const name = (host ?? '').toLowerCase().replace(/:\d+$/, '')
  return /^(?:(?:[\w-]+\.)*localhost|127(?:\.\d{1,3}){3}|\[::1\])$/.test(name)
}

/** Serves the panel and its data. Registered in development only. */
export function createPanelHandler(state: () => Promise<PanelState>, network = false) {
  return defineEventHandler(async (event: H3Event) => {
    if (!network && !isLocal(event.node.req.socket.remoteAddress, event.node.req.headers.host))
      throw createError({ statusCode: 403, statusMessage: 'The SEO panel answers only on this computer. To open it to your network, set ultimateSeo.devtools to "network".' })
    const [path] = event.path.split('?', 1)
    setResponseHeaders(event, { 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' })
    if (event.method === 'GET' && (path === '/' || path === '')) {
      setResponseHeaders(event, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': 'default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; connect-src \'self\'; img-src * data:; frame-ancestors \'self\'; base-uri \'none\'; form-action \'none\'' })
      return page
    }
    if (event.method === 'GET' && path === '/data')
      return state()
    if (event.method === 'GET' && path === '/trace') {
      const from = getQuery(event).path
      if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//') || from.length > 2000)
        throw createError({ statusCode: 400, statusMessage: 'Start the address with /' })
      const { hops, loop } = trace(createMatcher((await state()).rules), from)
      return { loop, hops: hops.map(h => ({ status: h.status, to: h.location ?? '', rule: h.rule.from })) }
    }
    if (event.method === 'POST' && path === '/inspect') {
      const { path: wanted, origin } = getQuery(event)
      if (typeof wanted !== 'string' || !wanted.startsWith('/') || wanted.startsWith('//') || typeof origin !== 'string' || !/^https?:\/\/[^/]+$/.test(origin) || !URL.canParse(origin))
        throw createError({ statusCode: 400, statusMessage: 'Not a page of this site' })
      if (Number(event.node.req.headers['content-length'] ?? 0) > MAX_PAGE)
        throw createError({ statusCode: 413, statusMessage: 'The page is over 10 MB' })
      const html = await readRawBody(event, 'utf8') ?? ''
      const known = (await state()).pages.find(p => p.path === wanted.split(/[?#]/, 1)[0])
      return inspect(html, wanted, known?.keyphrases ?? [], origin)
    }
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  })
}
