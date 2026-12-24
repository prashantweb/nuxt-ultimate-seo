import { describe, expect, it } from 'vitest'
import { auditPages, hasNoindex, readPage, readSitemap } from '../../src/runtime/core'

const site = 'https://s.test'
const html = (o: { title?: string, canon?: string, head?: string, body?: string, desc?: string } = {}) =>
  `<html><head><title>${o.title ?? 'T'}</title><meta name="description" content="${o.desc ?? 'D'}">${o.canon ? `<link rel="canonical" href="${o.canon}">` : ''}${o.head ?? ''}</head><body><h1>H</h1>${o.body ?? ''}</body></html>`
const page = (path: string, o: Parameters<typeof html>[0] & { status?: number, headers?: Record<string, string>, redirectedTo?: string } = {}) =>
  readPage(html({ canon: site + path, title: `T ${path}`, desc: `D ${path}`, ...o }), { url: site + path, ...o })
const codes = (input: Omit<Parameters<typeof auditPages>[0], 'site'>) => auditPages({ site, ...input }).map(f => f.code)

describe('reading HTML', () => {
  it('ignores a title inside an SVG and text in scripts', () => {
    const p = readPage('<body><svg><title>icon</title></svg><script>var x="secret"</script><title>Real &amp; good</title><p>Hello</p></body>', { url: site })
    expect(p.title).toBe('Real & good')
    expect(p.text).not.toMatch(/secret|icon/)
  })
  it('reads JSON-LD types and catches broken JSON', () => {
    const p = readPage('<script type="application/ld+json">{"@graph":[{"@type":"Article"},{"@type":["A","B"]}]}</script><script type="application/ld+json">{oops}</script>', { url: site })
    expect(p.jsonLd[0]).toMatchObject({ valid: true, types: ['Article', 'A', 'B'] })
    expect(p.jsonLd[1]?.valid).toBe(false)
  })
  it('keeps only same-site links', () => {
    const p = readPage('<a href="b?x=1#y">1</a><a href="https://o.com/">2</a><a href="mailto:a@b.c">3</a><a href="http://[bad">4</a>', { url: `${site}/a/` })
    expect(p.links).toEqual(['/a/b'])
  })
  it('reads sitemaps, indexes, CDATA and image entries', () => {
    expect(readSitemap('<urlset><url><loc> https://s.test/a?x=1&amp;y=2 </loc><image:image><image:loc>https://s.test/i.png</image:loc></image:image></url><url><loc><![CDATA[https://s.test/b]]></loc></url></urlset>'))
      .toEqual({ index: false, locs: ['https://s.test/a?x=1&y=2', 'https://s.test/b'], dates: {} })
    expect(readSitemap('<sitemapindex><sitemap><loc>https://s.test/1.xml</loc></sitemap></sitemapindex>').index).toBe(true)
  })
})

describe('indexability', () => {
  it('passes a healthy site', () => {
    expect(codes({ complete: true, sitemap: ['/', '/a'], pages: [page('/', { body: '<a href="/a">a</a>' }), page('/a', { body: '<a href="/">h</a>' })] })).toEqual([])
  })
  it('catches noindex in the sitemap from meta and header', () => {
    expect(codes({ sitemap: ['/a'], pages: [page('/a', { head: '<meta name="robots" content="NOINDEX, follow">' })] })).toEqual(['sitemap-noindex'])
    expect(codes({ sitemap: ['/a'], pages: [page('/a', { headers: { 'x-robots-tag': 'none' } })] })).toEqual(['sitemap-noindex'])
  })
  it('does not mistake max-image-preview:none style words', () => {
    expect(codes({ sitemap: ['/a'], pages: [page('/a', { head: '<meta name="robots" content="index, max-image-preview:large">' })] })).toEqual([])
    expect(codes({ sitemap: ['/a'], pages: [page('/a', { head: '<meta name="robots" content="index, max-image-preview:none">' })] })).toEqual([])
  })
  it('reads crawler-specific X-Robots-Tag headers', () => {
    expect(hasNoindex('otherbot: noindex, nofollow')).toBe(false)
    expect(hasNoindex('googlebot: nofollow, noindex')).toBe(true)
    expect(hasNoindex('otherbot: nofollow, googlebot: noindex')).toBe(true)
    expect(hasNoindex('unavailable_after: 2030-01-01, noindex')).toBe(true)
  })
  it('catches bad sitemap entries', () => {
    expect(codes({ sitemap: ['/a'], pages: [page('/a', { status: 404 })] })).toEqual(['sitemap-bad-status'])
    expect(codes({ sitemap: ['/a'], pages: [page('/a', { redirectedTo: '/b' })] })).toEqual(['sitemap-redirect'])
    expect(codes({ sitemap: ['/x'], complete: true, pages: [page('/')] })).toEqual(['sitemap-missing-page'])
    expect(codes({ sitemap: ['/x'], pages: [page('/')] })).toEqual([])
  })
  it('catches canonical problems', () => {
    expect(codes({ pages: [page('/a', { canon: `${site}/b` }), page('/b', { status: 404 })] })).toEqual(['canonical-broken'])
    expect(codes({ pages: [page('/a', { canon: `${site}/b` }), page('/b', { head: '<meta name="robots" content="noindex">' })] })).toEqual(['canonical-noindex'])
    expect(codes({ pages: [page('/a', { head: `<link rel="canonical" href="${site}/z">` })] })).toEqual(['canonical-multiple'])
    expect(codes({ pages: [page('/a', { canon: '' })] })).toEqual(['canonical-missing'])
    expect(codes({ pages: [page('/a', { canon: 'https://other.test/a' })] })).toEqual(['canonical-other-site'])
    expect(codes({ pages: [page('/a', { canon: 'http://[bad' })] })).toEqual(['canonical-invalid'])
    expect(codes({ pages: [page('/a', { canon: `${site}/a?utm_source=x` })] })).toEqual(['canonical-query'])
  })
  it('accepts a relative canonical and Unicode in either form', () => {
    expect(codes({ pages: [page('/caf%C3%A9', { canon: '/café' })] })).toEqual([])
  })
  it('warns when a sitemap page is not the canonical one', () => {
    expect(codes({ sitemap: ['/a'], pages: [page('/a', { canon: `${site}/b` }), page('/b')] })).toEqual(['sitemap-not-canonical'])
  })
  it('spots soft 404s, duplicates, orphans and broken JSON-LD', () => {
    expect(codes({ pages: [page('/a', { title: 'Page not found' })] })).toEqual(['soft-404'])
    expect(codes({ pages: [page('/a', { title: 'Same' }), page('/b', { title: 'Same' })] })).toEqual(['title-duplicate'])
    expect(codes({ complete: true, pages: [page('/'), page('/a')] })).toEqual(['orphan-page'])
    expect(codes({ pages: [page('/a', { body: '<script type="application/ld+json">{</script>' })] })).toEqual(['jsonld-invalid'])
  })
  it('does not count a page linking to itself', () => {
    expect(codes({ complete: true, pages: [page('/'), page('/a', { body: '<a href="/a/">me</a>' })] })).toEqual(['orphan-page'])
  })
  it('checks that hreflang links back', () => {
    const alt = (h: string) => `<link rel="alternate" hreflang="hi" href="${site}${h}">`
    expect(codes({ pages: [page('/a', { head: alt('/hi/a') }), page('/hi/a')] })).toEqual(['hreflang-no-return'])
    expect(codes({ pages: [page('/a', { head: alt('/hi/a') }), page('/hi/a', { head: alt('/a') })] })).toEqual([])
  })
})
