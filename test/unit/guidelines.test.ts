import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compareSites } from '../../src/cli/compare'
import { checkCrawlers } from '../../src/cli/crawlers'
import { probeSite } from '../../src/cli/probe'
import { reportPage, reportText } from '../../src/cli/report'
import { checkGuidelines, checkSameness, checkSitemapDates, compareRedirectOwners, GUIDELINES, guidelineOf, isAffiliateLink, judge, readImage, readLimits, readPage } from '../../src/runtime/core'
import { buildSite, FAULTS, filler, html, scoreFindings, SITE } from '../benchmark/site'

const now = Date.parse('2026-12-24T12:00:00Z')
const check = (body: string, more = {}) => checkGuidelines([readPage(html('/x', { body, ...more }), { url: `${SITE}/x` })], { site: SITE, now }).map(f => f.code)

describe('accuracy', () => {
  it('finds every planted fault and raises no false alarm', async () => {
    const { findings } = await probeSite(SITE, { fetch: buildSite().fetch, max: 500 })
    const { missed, alarms } = scoreFindings(findings)
    expect(missed.map(f => f.id)).toEqual([])
    expect(alarms.map(f => `${f.code} ${f.target}`)).toEqual([])
    expect(FAULTS.length).toBeGreaterThanOrEqual(50)
  })
})

describe('written rules', () => {
  it('has a place for every finding a site check can raise', () => {
    const codes = new Set<string>()
    const read = (dir: string, only?: RegExp) => readdirSync(dir).filter(f => !only || only.test(f)).forEach((f) => {
      const text = readFileSync(join(dir, f), 'utf8')
      for (const m of text.matchAll(/(?:add\('?\w+'?(?: \? [^,]+)?, |group\('\w+', |code: )'([a-z][a-z\d]+(?:-[a-z\d]+)+)'/g))
        codes.add(m[1]!)
    })
    read('src/runtime/core', /^(?:audit|guidelines|schema|speed|links|leaks|hydration|robots|pinterest)\.ts$/)
    read('src/cli', /^(?:probe|images|crawlers|hydrated|pins|leaks)\.ts$/)
    expect(codes.size).toBeGreaterThan(90)
    expect([...codes].filter(c => !guidelineOf(c))).toEqual([])
  })
  it('names each finding once and links to the vendor\'s own pages', () => {
    const all = GUIDELINES.flatMap(g => g.codes)
    expect(all.filter((c, i) => all.indexOf(c) !== i)).toEqual([])
    expect(GUIDELINES.every(g => !g.url || /^https:\/\/(?:developers\.google\.com|developers\.pinterest\.com|help\.pinterest\.com)\//.test(g.url))).toBe(true)
  })
  it('says what was not tested instead of passing it', () => {
    const judged = judge([], new Set())
    expect(judged.find(j => j.guideline.id === 'javascript')!.verdict).toBe('untested')
    expect(judged.find(j => j.guideline.id === 'titles')!.verdict).toBe('pass')
    const report = { site: '<b>x</b>', date: '2026-12-24', pages: 1, rendered: 0, judged: judge([{ code: 'title-missing', severity: 'error', evidence: 'google-documented', target: '/', message: '<script>alert(1)</script>' }], new Set()), other: [] }
    expect(reportText(report)).toMatch(/FIX +Titles[\s\S]*NOT TESTED/)
    expect(reportPage(report, '1')).not.toMatch(/<script>|<b>x/)
  })
})

describe('limits on what Google may show', () => {
  it('combines rules the way Google does', () => {
    expect(readLimits(['max-snippet:50, max-snippet:20'])).toEqual({ snippet: 20, image: undefined })
    expect(readLimits(['max-snippet:-1, max-image-preview:large'])).toEqual({ snippet: -1, image: 'large' })
    expect(readLimits(['max-image-preview:large', 'googlebot: max-image-preview:none'])).toEqual({ snippet: -1, image: 'none' })
    expect(readLimits(['otherbot: nosnippet, max-image-preview:none'])).toEqual({ snippet: -1, image: undefined })
    expect(readLimits(['unavailable_after: 25 Jun 2030 15:00:00 PST, nosnippet'])).toEqual({ snippet: 0, image: undefined })
  })
})

describe('details that could mislead', () => {
  it('knows affiliate links from shop links', () => {
    expect(['https://www.amazon.co.uk/dp/1?tag=a-21', 'https://amzn.to/x', 'https://click.linksynergy.com/a', 'https://www.flipkart.com/p?affid=me'].map(u => isAffiliateLink(u))).toEqual([true, true, true, true])
    expect(['https://www.amazon.co.uk/dp/1', 'https://notamzn.to/x', 'https://amazon.example/?tag=a', 'https://ebay.com/itm/1'].map(u => isAffiliateLink(u))).toEqual([false, false, false, false])
    expect(isAffiliateLink('https://shop.partner.example/x', ['partner.example'])).toBe(true)
    expect(isAffiliateLink('/go/oud', ['/go/'])).toBe(true)
  })
  it('accepts places named in other scripts and percent-encoded', () => {
    expect(check('<h2 id="इत्र">x</h2><a href="#%E0%A4%87%E0%A4%A4%E0%A5%8D%E0%A4%B0">attar notes</a>')).not.toContain('link-place-missing')
    expect(check('<a href="#%E0%A4%A">broken code</a>')).toContain('link-place-missing')
  })
  it('counts data-nosnippet only around text, and copes with broken HTML', () => {
    expect(check(`<div data-nosnippet>${filler('q')}${filler('r')}${filler('s')}</div></div></span><p>after</p>`)).toContain('snippet-hidden-text')
    expect(check('<span data-nosnippet>x</span>')).not.toContain('snippet-hidden-text')
  })
  it('does not call language versions or list pages copies of each other', () => {
    const page = (path: string, body: string) => readPage(html(path, { body, bare: true }), { url: SITE + path })
    expect(checkSameness([page('/en', filler('one')), page('/hi', filler('two')), page('/a', '<p>Short.</p>'), page('/b', '<p>Short.</p>')]).map(f => f.code)).toEqual(['content-thin'])
  })
  it('stays fast on 3,000 pages', () => {
    const pages = Array.from({ length: 3000 }, (_, i) => readPage(html(`/p-${i}`, {}), { url: `${SITE}/p-${i}` }))
    const start = Date.now()
    expect(checkSameness(pages)).toEqual([])
    expect(Date.now() - start).toBeLessThan(20_000)
  }, 60_000)
  it('reads sitemap dates', () => {
    const codes = (dates: Record<string, string>) => checkSitemapDates(dates, 1, now).map(f => f.code)
    expect(codes({ a: '2026-12-01', b: '2026-12-01T10:00:00+05:30', c: '2026' })).toEqual([])
    expect(codes({ a: '01.12.2026' })).toEqual(['sitemap-date-invalid'])
    expect(codes({ a: '2027-02-01' })).toEqual(['sitemap-date-future'])
    expect(codes(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`${SITE}/${i}`, '2026-12-24T10:00:00Z'])))).toEqual(['sitemap-date-same'])
  })
  it('finds redirects that two modules answer', () => {
    const codes = (ours: string, to: string) => compareRedirectOwners([{ from: ours, to }], [{ from: '/old', to: '/new', status: 301 }, { from: '/shop/**', to: 'https://shop.example/**' }]).map(f => f.severity)
    expect(codes('/old', '/other')).toEqual(['error'])
    expect(codes('/old', '/new')).toEqual(['info'])
    expect(codes('/new', '/old')[0]).toBe('error')
    expect(codes('/fine', '/new')).toEqual([])
  })
})

describe('icons', () => {
  it('reads the largest size in an .ico file and refuses text that pretends to be one', () => {
    const ico = new Uint8Array(64)
    ico.set([0, 0, 1, 0, 2, 0, 16, 16])
    ico.set([48, 48], 22)
    expect(readImage(ico)).toEqual({ type: 'ico', width: 48, height: 48 })
    expect(readImage(new TextEncoder().encode('data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP')).type).toBe('unknown')
  })
})

describe('crawlers', () => {
  const pages = [readPage(html('/'), { url: `${SITE}/` })]
  const answer = (route: (agent: string) => Response) => (async (_: unknown, init?: RequestInit) => route(new Headers(init?.headers).get('user-agent')!)) as typeof fetch
  it('reports a refused crawler and a page made for crawlers', async () => {
    const refused = await checkCrawlers(SITE, pages, answer(a => /Pinterestbot|Perplexity/.test(a) ? new Response('', { status: 403 }) : new Response(html('/'))))
    expect(refused.findings.map(f => [f.code, f.severity])).toEqual([['crawler-refused', 'warn'], ['crawler-refused', 'info']])
    const cloaked = await checkCrawlers(SITE, pages, answer(a => new Response(/Googlebot/.test(a) ? html('/', { title: 'Cheap perfume' }) : html('/'))))
    expect(cloaked.findings.map(f => f.code)).toEqual(['crawler-other-content'])
  })
  it('says nothing about crawlers when the site is down for everyone', async () => {
    expect(await checkCrawlers(SITE, pages, answer(() => new Response('', { status: 503 })))).toEqual({ findings: [], asked: 0 })
  })
})

describe('comparing a new version with the live site', () => {
  const build = (routes: Record<string, string | number>, origin = SITE) => (async (input: string | URL) => {
    const { pathname, origin: asked } = new URL(input)
    if (asked !== origin)
      throw new TypeError(`${asked} must not be asked`)
    const hit = pathname === '/robots.txt' ? `Sitemap: ${SITE}/sitemap.xml` : pathname === '/sitemap.xml' ? `<urlset>${Object.keys(routes).filter(p => typeof routes[p] === 'string').map(p => `<url><loc>${SITE}${p}</loc></url>`).join('')}</urlset>` : routes[pathname]
    return typeof hit === 'string' ? new Response(hit) : new Response(null, { status: hit ?? 404, headers: hit === 301 ? { location: '/new-name' } : {} })
  }) as typeof fetch
  const preview = 'https://next.pages.dev'
  const both = (live: Record<string, string>, next: Record<string, string | number>) => compareSites(preview, SITE, { fetch: (async (i: string | URL) => new URL(i).origin === SITE ? build(live)(i) : build(next, preview)(i)) as typeof fetch })
  const live = { '/': html('/'), '/a': html('/a', { schema: { '@type': 'Article' } }), '/b': html('/b'), '/c': html('/c') }

  it('stays quiet when nothing changes', async () => {
    expect((await both(live, live)).findings).toEqual([])
  })
  it('stops lost pages, noindex and lost text, and accepts redirects', async () => {
    const { findings } = await both(live, { '/': html('/', { head: '<meta name="robots" content="noindex">' }), '/a': html('/a', { bare: true }), '/b': 301, '/new-name': html('/new-name') })
    const found = Object.fromEntries(findings.map(f => [`${f.code} ${f.target}`, f.severity]))
    expect(found).toMatchObject({ 'release-noindex /': 'error', 'release-text /a': 'error', 'release-schema /a': 'warn', 'release-moved /b': 'info', 'release-lost /c': 'error', 'release-new /new-name': 'info' })
  })
  it('reads two local copies as the public site they both belong to', async () => {
    const extra = { ...live, '/': html('/', { body: '<a href="/unlisted">Unlisted notes</a>' }) }
    const local = (origin: string) => async (i: string | URL) => new URL(i).pathname === '/unlisted' ? new Response(html('/unlisted')) : build(extra, origin)(i)
    const [a, b] = ['http://127.0.0.1:1', 'http://127.0.0.1:2'] as const
    const { findings } = await compareSites(a, b, { fetch: (async (i: string | URL) => local(new URL(i).origin === a ? a : b)(i)) as typeof fetch })
    expect(findings).toEqual([])
  })
  it('refuses to compare with nothing', async () => {
    await expect(both(live, {})).rejects.toThrow('nothing to compare')
  })
})
