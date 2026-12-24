import type { Finding } from '../../src/runtime/core'

export const SITE = 'https://bench.example'
export const NOW = Date.parse('2026-12-24T12:00:00Z')

/** A minimal PNG header, which is all a size check reads. */
export function png(width: number, height: number, bytes = 1000): Uint8Array {
  const out = new Uint8Array(bytes)
  out.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(out.buffer).setUint32(16, width)
  new DataView(out.buffer).setUint32(20, height)
  return out
}

export interface PageSpec {
  title?: string | null
  description?: string | null
  canonical?: string | null
  head?: string
  body?: string
  h1?: string | null
  schema?: unknown
  viewport?: boolean
  lang?: string
  /** Leave the filler text out. */
  bare?: boolean
  outside?: string
}

const TOPICS = 'amber,bergamot,cedar,davana,elemi,fig,galbanum,honey,iris,jasmine,kumquat,lavender,mimosa,neroli,orris,patchouli,quince,rose,saffron,tonka,ume,vetiver,woodsmoke,ylang,zest,cocoa,plum,basil,mint,pepper,clove,tea,leather,musk,moss,lime,pear,sage,thyme,violet'.split(',')
/** Different running text for every page, long enough to count as content. */
export function filler(seed: string): string {
  let n = [...seed].reduce((s, c) => Math.imul(s ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0
  const pick = () => TOPICS[(n = (Math.imul(n, 1664525) + 1013904223) >>> 0) % TOPICS.length]!
  return Array.from({ length: 6 }, () => `<p>A note on ${pick()} and ${pick()}, with ${pick()} beside ${pick()}. The ${pick()} fades after ${n % 9 + 2} hours while ${pick()} stays near the skin, and ${pick()} returns when the ${pick()} has gone.</p>`).join('')
}

export function html(path: string, spec: PageSpec = {}): string {
  const name = path === '/' ? 'Bench journal of scents' : `Notes about ${path.slice(1).replace(/[-/]/g, ' ')}`
  const { title = name, description = `What we learned from wearing ${path.slice(1) || 'every scent'} for a week.`, canonical = SITE + path, h1 = name, viewport = true, lang = 'en' } = spec
  return `<!DOCTYPE html><html lang="${lang}"><head>${title === null ? '' : `<title>${title}</title>`}${description === null ? '' : `<meta name="description" content="${description}">`}${canonical === null ? '' : `<link rel="canonical" href="${canonical}">`}${viewport ? '<meta name="viewport" content="width=device-width">' : ''}<link rel="icon" href="/icon.png">${spec.schema ? `<script type="application/ld+json">${JSON.stringify(spec.schema)}</script>` : ''}${spec.head ?? ''}</head><body>${spec.outside ?? ''}<main>${h1 === null ? '' : `<h1>${h1}</h1>`}${spec.bare ? '' : filler(path)}${spec.body ?? ''}</main></body></html>`
}

export const article = (path: string, more: Record<string, unknown> = {}) => ({ '@context': 'https://schema.org', '@type': 'Article', 'headline': path, 'datePublished': '2026-11-02', 'author': { '@type': 'Person', 'name': 'Asha Rao', 'url': `${SITE}/about` }, ...more })
const BYLINE = '<p>By <a href="/about">Asha Rao</a>, 2 November 2026</p>'
const SHARE = `<meta property="og:type" content="article"><meta property="og:title" content="x"><meta property="og:description" content="x"><meta property="og:image" content="${SITE}/wide.png"><meta name="robots" content="max-image-preview:large">`

export type Answer = string | Uint8Array | { status: number, to?: string, body?: string }
export interface Fault {
  id: string
  /** What is wrong, in words. */
  what: string
  area: 'Indexing' | 'Search results' | 'AI and Discover' | 'Links' | 'Images' | 'Structured data' | 'Honesty' | 'Speed and phones' | 'Pinterest'
  /** Any of these findings, on `at`, counts as found. */
  codes: string[]
  at?: string
  routes: Record<string, Answer>
  sitemap?: string[]
}

const one = (id: string, area: Fault['area'], what: string, codes: string | string[], spec: PageSpec, extra: Partial<Fault> = {}): Fault =>
  ({ id, area, what, codes: [codes].flat(), at: `/${id}`, routes: { [`/${id}`]: html(`/${id}`, spec) }, ...extra })
const post = (id: string, area: Fault['area'], what: string, codes: string | string[], schema: Record<string, unknown>, body = BYLINE, head = SHARE): Fault =>
  one(id, area, what, codes, { schema: article(`/${id}`, schema), body, head })

const TWIN = filler('twins')

export const FAULTS: Fault[] = [
  // Indexing
  one('noindex-listed', 'Indexing', 'Page in the sitemap is marked noindex', 'sitemap-noindex', { head: '<meta name="robots" content="noindex">' }),
  { id: 'gone-listed', area: 'Indexing', what: 'Page in the sitemap returns 404', codes: ['sitemap-bad-status'], at: '/gone-listed', routes: { '/gone-listed': { status: 404 } } },
  { id: 'moved-listed', area: 'Indexing', what: 'Page in the sitemap redirects', codes: ['sitemap-redirect'], at: '/moved-listed', routes: { '/moved-listed': { status: 301, to: '/plain-one' } } },
  { id: 'behind-redirect', area: 'Indexing', what: 'Page behind a redirect has no title', codes: ['title-missing'], at: '/behind-redirect-new', routes: { '/behind-redirect': { status: 301, to: '/behind-redirect-new' }, '/behind-redirect-new': html('/behind-redirect-new', { title: null }) } },
  one('canonical-dead', 'Indexing', 'Canonical address returns 404', 'canonical-broken', { canonical: `${SITE}/gone-listed` }),
  one('canonical-none', 'Indexing', 'No canonical address', 'canonical-missing', { canonical: null }),
  one('canonical-two', 'Indexing', 'Two different canonical addresses', 'canonical-multiple', { head: `<link rel="canonical" href="${SITE}/plain-one">` }),
  one('canonical-away', 'Indexing', 'Canonical points to another site', 'canonical-other-site', { canonical: 'https://elsewhere.example/a' }),
  one('canonical-conflict', 'Indexing', 'Sitemap and canonical disagree', 'sitemap-not-canonical', { canonical: `${SITE}/plain-one` }),
  one('soft-missing', 'Indexing', '"Page not found" with status 200', 'soft-404', { title: 'Page not found', h1: 'Page not found' }),
  one('lang-one-way', 'Indexing', 'Language version does not link back', 'hreflang-no-return', { head: `<link rel="alternate" hreflang="hi" href="${SITE}/plain-two">` }),
  one('unlisted', 'Indexing', 'Page is missing from the sitemap', 'sitemap-incomplete', {}),
  // Search results
  one('no-title', 'Search results', 'No title', 'title-missing', { title: null }),
  one('no-description', 'Search results', 'No description', 'description-missing', { description: null }),
  { id: 'same-title', area: 'Search results', what: 'Two pages share a title', codes: ['title-duplicate'], routes: { '/same-title-a': html('/same-title-a', { title: 'The same title' }), '/same-title-b': html('/same-title-b', { title: 'The same title' }) } },
  { id: 'same-description', area: 'Search results', what: 'Two pages share a description', codes: ['description-duplicate'], routes: { '/same-text-a': html('/same-text-a', { description: 'One text for two pages.' }), '/same-text-b': html('/same-text-b', { description: 'One text for two pages.' }) } },
  one('half-title', 'Search results', 'Half of the title is empty', 'title-half', { title: '| Bench journal' }),
  one('vague-title', 'Search results', 'Title says only "Untitled"', 'title-vague', { title: 'Untitled' }),
  one('stuffed-title', 'Search results', 'Title repeats a word', 'title-repeats', { title: 'Perfume guide: best perfume, cheap perfume, perfume shop' }),
  one('old-year', 'Search results', 'Title and heading name different years', 'title-old-year', { title: 'Best winter scents 2024', h1: 'Best winter scents 2027' }),
  one('two-headings', 'Search results', 'Two main headings', 'h1-count', { body: '<h1>Another main heading</h1>' }),
  // AI and Discover
  one('no-snippet', 'AI and Discover', 'nosnippet keeps the page out of AI answers', 'snippet-blocked', { head: '<meta name="robots" content="nosnippet">' }),
  one('zero-snippet', 'AI and Discover', 'max-snippet:0 does the same', 'snippet-blocked', { head: '<meta name="googlebot" content="index, max-snippet: 0">' }),
  one('muted-text', 'AI and Discover', 'data-nosnippet covers the whole article', 'snippet-hidden-text', { bare: true, body: `<div data-nosnippet>${filler('/muted-text')}</div>` }),
  one('muted-wrong', 'AI and Discover', 'data-nosnippet on an element where it has no effect', 'nosnippet-element', { body: '<p data-nosnippet>Not hidden at all.</p>' }),
  post('small-preview', 'AI and Discover', 'Large image previews are switched off', 'preview-small', {}, BYLINE, `${SHARE.replace('max-image-preview:large', 'max-image-preview:standard')}`),
  post('small-image', 'AI and Discover', 'Main image too small for Discover', 'discover-image-small', { image: `${SITE}/pin.png` }, BYLINE, SHARE.replace('/wide.png', '/tiny.png')),
  post('logo-image', 'AI and Discover', 'Main image is the logo', 'discover-logo', {}, BYLINE, SHARE.replace('/wide.png', '/logo.png')),
  post('no-main-image', 'AI and Discover', 'Article names no main image', 'discover-image-missing', {}, BYLINE, '<meta property="og:type" content="article"><meta property="og:title" content="x"><meta property="og:description" content="x"><meta name="robots" content="max-image-preview:large">'),
  // Links
  one('dead-link', 'Links', 'Link to a missing page', 'link-broken', { body: '<p>See <a href="/never-existed">the lost notes</a>.</p>' }, { at: '/never-existed' }),
  one('error-link', 'Links', 'Link to a page that crashes', 'link-error', { body: '<p>See <a href="/crash">the crash notes</a>.</p>' }, { at: '/crash', routes: { '/error-link': html('/error-link', { body: '<p>See <a href="/crash">the crash notes</a>.</p>' }), '/crash': { status: 500 } } }),
  one('dead-place', 'Links', 'Link to a heading that does not exist', 'link-place-missing', { body: '<p>Jump to <a href="/plain-one#storage">storage tips</a>.</p>' }),
  one('script-link', 'Links', 'Link that only runs a script', 'link-not-crawlable', { body: '<p><a href="javascript:void(0)">Show all notes</a></p>' }),
  one('empty-link', 'Links', 'Link without an address', 'link-not-crawlable', { body: '<p><a>All notes</a></p>' }),
  one('vague-link', 'Links', 'Link text "click here"', 'link-text-vague', { body: '<p>For more, <a href="/plain-one">click here</a>.</p>' }),
  one('nameless-link', 'Links', 'Image link without any text', 'link-no-text', { body: '<a href="/plain-one"><img src="/wide.png" alt="" width="1600" height="900"></a>' }),
  // Images
  one('no-alt', 'Images', 'Image without alt text', 'image-alt-missing', { body: '<img src="/wide.png" width="1600" height="900">' }),
  one('lost-image', 'Images', 'Image file is missing', 'image-broken', { body: '<img src="/lost.png" alt="Lost" width="10" height="10">' }, { at: '/lost.png' }),
  one('fake-image', 'Images', 'Image address returns a web page', 'image-broken', { body: '<img src="/fake.png" alt="Fake" width="10" height="10">' }, { at: '/fake.png', routes: { '/fake-image': html('/fake-image', { body: '<img src="/fake.png" alt="Fake" width="10" height="10">' }), '/fake.png': '<!DOCTYPE html><html><body>Welcome</body></html>' } }),
  one('heavy-image', 'Images', 'Image of 900 KB', 'image-heavy', { body: '<img src="/heavy.png" alt="Heavy" width="10" height="10">' }, { at: '/heavy.png' }),
  one('lazy-top', 'Images', 'First image loads lazily', 'image-lazy-top', { bare: true, body: `<img src="/wide.png" alt="Bottle" width="1600" height="900" loading="lazy">${filler('/lazy-top')}` }),
  one('image-no-address', 'Images', 'Image has no src, only a script attribute', 'image-no-src', { body: '<img data-src="/wide.png" alt="Bottle" width="1600" height="900">' }),
  // Structured data
  one('broken-json', 'Structured data', 'Structured data is not valid JSON', 'jsonld-invalid', { head: '<script type="application/ld+json">{"@type": "Article",}</script>' }),
  post('bad-date', 'Structured data', 'Date is not in ISO form', 'schema-date', { datePublished: '02/11/2026' }),
  post('date-order', 'Structured data', 'Changed before it was published', 'schema-date-order', { dateModified: '2026-10-01' }),
  post('no-author', 'Structured data', 'Article without an author', 'schema-author-missing', { author: undefined }),
  post('lost-reference', 'Structured data', 'Refers to an item that is not on the page', 'schema-broken-reference', { publisher: { '@id': '#nobody' } }),
  one('product-half', 'Structured data', 'Product without offers or reviews', 'schema-required', { schema: { '@context': 'https://schema.org', '@type': 'Product', 'name': 'Oud 7' } }),
  // Honesty
  post('hidden-author', 'Honesty', 'Author named only in structured data', 'author-not-shown', { author: { '@type': 'Person', 'name': 'Maya Lindqvist', 'url': `${SITE}/about` } }, '<p>2 November 2026</p>'),
  post('hidden-date', 'Honesty', 'Date named only in structured data', 'date-not-shown', {}, '<p>By <a href="/about">Asha Rao</a></p>'),
  post('other-date', 'Honesty', 'Readers see another date than Google', 'date-differs', {}, '<p>By <a href="/about">Asha Rao</a> <time datetime="2026-12-20">20 December 2026</time></p>'),
  post('future-date', 'Honesty', 'Publishing date in the future', 'date-future', { datePublished: '2027-03-01' }, '<p>By <a href="/about">Asha Rao</a>, 1 March 2027</p>'),
  one('secret-rating', 'Honesty', 'Rating that readers cannot see', 'rating-not-shown', { schema: { '@context': 'https://schema.org', '@type': 'Product', 'name': 'Oud 7', 'offers': { '@type': 'Offer', 'price': 10, 'priceCurrency': 'EUR' }, 'aggregateRating': { '@type': 'AggregateRating', 'ratingValue': '4.83', 'reviewCount': 12 } } }),
  one('bare-affiliate', 'Honesty', 'Affiliate link that is not marked', 'affiliate-unmarked', { body: '<p>As an affiliate we may earn a commission. <a href="https://www.amazon.in/dp/B0?tag=bench-21">Oud 7 at Amazon</a></p>' }),
  one('silent-shop', 'Honesty', 'Affiliate link without a disclosure', 'affiliate-undisclosed', { body: '<p><a rel="sponsored" href="https://amzn.to/abc">Oud 7 at the shop</a></p>' }),
  { id: 'twins', area: 'Honesty', what: 'Two pages with nearly the same text', codes: ['content-same'], routes: { '/scent-shop-delhi': html('/scent-shop-delhi', { bare: true, body: `${TWIN}<p>Visit us in Delhi.</p>` }), '/scent-shop-mumbai': html('/scent-shop-mumbai', { bare: true, body: `${TWIN}<p>Visit us in Mumbai.</p>` }) } },
  one('hidden-text', 'Honesty', 'Block of invisible text', 'text-hidden', { body: `<div style="font-size:0">${'cheap perfume online best perfume shop '.repeat(6)}</div>` }),
  // Speed and phones
  one('no-viewport', 'Speed and phones', 'Not set up for phones', 'viewport-missing', { viewport: false }),
  one('slow-script', 'Speed and phones', 'Script holds up the page', 'script-blocking', { head: '<script src="https://cdn.example/slow.js"></script>' }, { at: 'https://cdn.example/slow.js' }),
  one('plain-http', 'Speed and phones', 'File loaded over http', 'mixed-content', { body: '<img src="http://old.example/a.png" alt="Old" width="10" height="10">' }),
  one('refresh', 'Speed and phones', 'Meta refresh instead of a redirect', 'meta-refresh', { head: '<meta http-equiv="refresh" content="0; url=/plain-one">' }),
  // Pinterest
  one('rich-off', 'Pinterest', 'Rich Pins switched off', 'rich-pin-off', { head: '<meta name="pinterest-rich-pin" content="false">' }),
]

const LIST = Array.from({ length: 8 }, (_, i) => `<article><a href="/plain-one"><h2>Story number ${i} about a quiet cedar evening</h2><p>What eight hours with story ${i} taught us about wood, smoke and patience.</p></a></article>`).join('')

/** Pages with nothing wrong, several of them made to look suspicious. */
export const CLEAN: Record<string, Answer> = {
  '/plain-one': html('/plain-one'),
  '/plain-two': html('/plain-two'),
  '/pin-first': html('/pin-first', { schema: article('/pin-first', { image: `${SITE}/wide.png` }), head: SHARE.replace('/wide.png', '/pin.png'), body: BYLINE }),
  '/mail': html('/mail', { body: '<p>Write to <a href="/cdn-cgi/l/email-protection#a1b2"><span class="__cf_email__">[email&#160;protected]</span></a>.</p>' }),
  '/list-one': html('/list-one', { bare: true, body: LIST }),
  '/list-two': html('/list-two', { bare: true, body: LIST }),
  '/about': html('/about', { body: '<p>Asha Rao has written about scent since 2015.</p>' }),
  '/fix-a-404': html('/fix-a-404', { title: 'How to fix a 404 error in Nuxt', h1: 'How to fix a 404 error' }),
  '/not-found-in-stores': html('/not-found-in-stores', { title: 'Scents you will not have found in stores' }),
  '/home-scents': html('/home-scents', { title: 'Home scents that last | Bench' }),
  '/colon-title': html('/colon-title', { title: 'Oud: a short history - Bench' }),
  '/article-good': html('/article-good', { schema: article('/article-good', { dateModified: '2026-12-01T09:00:00+05:30' }), head: SHARE, body: '<p>By A. Rao. Updated <time datetime="2026-12-01">1 December 2026</time></p>' }),
  '/article-words': html('/article-words', { schema: article('/article-words'), head: SHARE, body: '<p>By Asha Rao on Nov 2nd, 2026</p>' }),
  '/article-timezone': html('/article-timezone', { schema: article('/article-timezone', { datePublished: '2026-11-01T20:30:00Z' }), head: SHARE, body: '<p>By Asha Rao, 02/11/2026</p>' }),
  '/article-hindi': html('/article-hindi', { lang: 'hi', schema: article('/article-hindi'), head: SHARE, body: '<p>Asha Rao, 2 नवंबर 2026</p>' }),
  '/graph': html('/graph', { schema: { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage', '@id': '#page', 'name': 'Graph', 'author': { '@id': '#asha' } }, { '@type': 'Person', '@id': '#asha', 'name': 'Asha Rao' }] } }),
  '/places': html('/places', { body: '<h2 id="storage">Storage</h2><p><a href="#storage">Go to storage</a>, <a href="#top">back to top</a>, <a href="/plain-one#:~:text=note">the note itself</a></p><a name="old"></a><p><a href="#old">older notes</a></p>' }),
  '/decorated': html('/decorated', { body: '<img src="/wide.png" alt="" width="1600" height="900"><a href="/plain-one" aria-label="Read about plain one"><img src="/wide.png" alt="" width="1600" height="900"></a>' }),
  '/lazy-below': html('/lazy-below', { body: `${filler('more')}<img src="/wide.png" alt="Bottle" loading="lazy" width="1600" height="900">` }),
  '/marked-affiliate': html('/marked-affiliate', { body: '<p>Some links are affiliate links; we may earn a commission. <a rel="nofollow sponsored" href="https://amzn.to/abc">Oud 7 at the shop</a></p>' }),
  '/plain-shop-link': html('/plain-shop-link', { body: '<p><a href="https://www.amazon.in/dp/B0">The page of the maker</a></p>' }),
  '/screen-reader': html('/screen-reader', { body: '<span style="position:absolute;left:-9999px">Skip to the notes</span>' }),
  '/quoted-part': html('/quoted-part', { body: '<p>We asked <span data-nosnippet>a private reader</span> about it.</p>' }),
  '/generous-robots': html('/generous-robots', { head: '<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1">' }),
  '/other-bot': html('/other-bot'),
  '/rated': html('/rated', { schema: { '@context': 'https://schema.org', '@type': 'Product', 'name': 'Oud 7', 'offers': { '@type': 'Offer', 'price': 10, 'priceCurrency': 'EUR' }, 'aggregateRating': { '@type': 'AggregateRating', 'ratingValue': '4.0', 'reviewCount': 12 } }, body: '<p>Readers give it 4 out of 5.</p>' }),
  '/two-years': html('/two-years', { title: 'Scents of 2026 and 2027 compared', h1: 'How 2026 differs from 2027' }),
  '/shop-delhi': html('/shop-delhi', { body: '<p>Two shops, two stories: this one has 30 years of oud behind it.</p>' }),
  '/shop-pune': html('/shop-pune', { body: '<p>Two shops, two stories: this one opened last spring.</p>' }),
}

export const FILES: Record<string, Answer> = {
  '/icon.png': png(96, 96),
  '/wide.png': png(1600, 900),
  '/tiny.png': png(600, 340),
  '/pin.png': png(1000, 1500),
  '/logo.png': png(1600, 900),
  '/heavy.png': png(1600, 900, 900_000),
}

/** One site that holds every fault and every clean page. */
export function buildSite(): { fetch: typeof fetch, paths: string[] } {
  const routes: Record<string, Answer> = { ...FILES, ...CLEAN }
  FAULTS.forEach(f => Object.assign(routes, f.routes))
  const hidden = new Set(['/behind-redirect-new', '/crash', '/fake.png'])
  const unlisted = '/unlisted'
  const paths = Object.keys(routes).filter(p => !(p in FILES) && !hidden.has(p))
  routes['/'] = html('/', { body: `<ul>${paths.filter(p => !['/gone-listed', '/moved-listed', '/behind-redirect'].includes(p)).map(p => `<li><a href="${p}">Notes ${p.slice(1).replace(/-/g, ' ')}</a></li>`).join('')}</ul>` })
  routes['/robots.txt'] = `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`
  routes['/sitemap.xml'] = `<urlset>${['/', ...paths.filter(p => p !== unlisted)].map((p, i) => `<url><loc>${SITE}${p}</loc><lastmod>2026-${String(i % 11 + 1).padStart(2, '0')}-10</lastmod></url>`).join('')}</urlset>`
  const respond = async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input)
    if (url.protocol === 'http:')
      return new Response(null, { status: 301, headers: { location: `https://${url.host}${url.pathname}` } })
    const path = url.pathname.length > 1 && url.pathname.endsWith('/') ? url.pathname.slice(0, -1) : url.pathname
    const hit = routes[path]
    if (hit === undefined)
      return new Response('<title>Page not found</title>', { status: 404 })
    if (path !== url.pathname)
      return new Response(null, { status: 301, headers: { location: path } })
    if (hit instanceof Uint8Array) {
      const part = new Headers(init?.headers).has('range') && hit.length > 65_536
      return new Response(new Uint8Array(part ? hit.slice(0, 65_536) : hit), part ? { status: 206, headers: { 'content-range': `bytes 0-65535/${hit.length}` } } : {})
    }
    return typeof hit === 'string' ? new Response(hit, { headers: path === '/other-bot' ? { 'x-robots-tag': 'otherbot: noindex, nosnippet' } : {} }) : new Response(hit.body ?? null, { status: hit.status, headers: hit.to ? { location: hit.to } : {} })
  }
  return { fetch: respond as typeof fetch, paths }
}

export interface Score { found: Fault[], missed: Fault[], alarms: Finding[] }

/** Not planted on purpose, but true. */
const ALSO_TRUE = new Set(['sitemap-redirect /behind-redirect'])

export function scoreFindings(findings: Finding[]): Score {
  const matches = (fault: Fault, f: Finding) => fault.codes.includes(f.code) && (!fault.at || f.target === fault.at)
  const found = FAULTS.filter(fault => findings.some(f => matches(fault, f)))
  const alarms = findings.filter(f => f.severity !== 'info' && !ALSO_TRUE.has(`${f.code} ${f.target}`) && !FAULTS.some(fault => matches(fault, f)))
  return { found, missed: FAULTS.filter(f => !found.includes(f)), alarms }
}
