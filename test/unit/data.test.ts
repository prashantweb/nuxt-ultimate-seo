import { describe, expect, it } from 'vitest'
import { compileRedirects, createManifest, createNotFoundLog, diffManifests, importRedirectsCsv, mapContentPath, mergeNotFound, pageMatches, parseCsv, slashTarget, toCsv } from '../../src/runtime/core'

describe('csv import', () => {
  it('reads a Yoast export', () => {
    const { rules, problems } = importRedirectsCsv('"Origin","Target","Type","Format"\r\n"old-post","new-post","301","plain"\r\n"^/tag/(.*)","/topics/$1","302","regex"\r\n"gone","","410","plain"\r\n')
    expect(problems).toEqual([])
    expect(rules).toEqual([
      { from: '/old-post', to: '/new-post', status: 301 },
      { from: '^/tag/(.*)', to: '/topics/$1', status: 302, match: 'regex' },
      { from: '/gone', status: 410 },
    ])
    expect(compileRedirects(rules).findings).toEqual([])
  })
  it('reads a Rank Math export and explains what it skips', () => {
    const { rules, problems } = importRedirectsCsv('id,source,matching,destination,type,category,status\n1,a,exact,https://s.test/b,301,,active\n2,shop,start,/store,301,,active\n3,foo,contains,/x,301,,active\n4,z,exact,/y,301,,inactive\n')
    expect(rules).toEqual([{ from: '/a', to: 'https://s.test/b', status: 301 }, { from: '/shop/**', to: '/store', status: 301 }])
    expect(problems.map(p => p.line)).toEqual([4, 5])
  })
  it('handles BOM, semicolons, quotes, line breaks in cells and blank lines', () => {
    expect(parseCsv('\uFEFFfrom;to\n"/a;b";"/c ""q"""\n\n"x\ny";z')).toEqual([['from', 'to'], ['/a;b', '/c "q"'], ['x\ny', 'z']])
  })
  it('passes a bad status through so the rule check rejects it', () => {
    const { rules } = importRedirectsCsv('from,to,status\n/a,/b,abc')
    expect(compileRedirects(rules).findings[0]?.code).toBe('redirect-invalid')
  })
  it('reports an empty or unknown file', () => {
    expect(importRedirectsCsv('').problems).toHaveLength(1)
    expect(importRedirectsCsv('foo,bar\n1,2').problems[0]?.message).toContain('foo, bar')
  })
  it('stops formulas in exports', () => {
    expect(toCsv([['=1+1', 'a,b', 'c"d']])).toBe('\'=1+1,"a,b","c""d"\r\n')
  })
})

describe('url manifest', () => {
  const m = (...e: [string, string, string?][]) => createManifest(e.map(([id, path, title]) => ({ id, path, title })))
  it('does nothing on the first deployment', () => {
    expect(diffManifests(undefined, m(['1', '/a']))).toEqual({ redirects: [], suggestions: [], removed: [], findings: [] })
  })
  it('redirects a moved document', () => {
    expect(diffManifests(m(['1', '/a']), m(['1', '/b'])).redirects).toEqual([{ from: '/a', to: '/b', status: 301 }])
  })
  it('ignores slash and encoding differences', () => {
    expect(diffManifests(m(['1', '/café/']), m(['1', '/caf%c3%a9'])).redirects).toEqual([])
  })
  it('adds no redirects when two documents swap addresses', () => {
    const d = diffManifests(m(['1', '/a'], ['2', '/b']), m(['1', '/b'], ['2', '/a']))
    expect(d.redirects).toEqual([])
    expect(d.findings.map(f => f.code)).toEqual(['url-reused', 'url-reused'])
  })
  it('only suggests when a file was renamed without a stable id', () => {
    const d = diffManifests(m(['a.md', '/a', 'Vanilla']), m(['b.md', '/b', 'Vanilla']))
    expect(d.redirects).toEqual([])
    expect(d.suggestions).toEqual([{ from: '/a', to: '/b', status: 301 }])
  })
  it('does not guess when several pages could match', () => {
    const d = diffManifests(m(['a', '/a', 'T']), m(['b', '/b', 'T'], ['c', '/c', 'T']))
    expect(d.suggestions).toEqual([])
    expect(d.removed).toHaveLength(1)
  })
  it('reports collisions', () => {
    expect(diffManifests(undefined, m(['1', '/a'], ['2', '/a'])).findings[0]?.code).toBe('url-collision')
    expect(diffManifests(undefined, m(['1', '/a'], ['1', '/b'])).findings[0]?.code).toBe('id-collision')
  })
})

describe('content addresses', () => {
  it('moves folders and single files, and drops files without a page', () => {
    const map = { '/pages/**': '/**', '/pages/home': '/', '/pages/parts/**': false, '/blog/**': '/news/**', '/**': '/**' } as const
    expect(mapContentPath('/pages/about', map)).toBe('/about')
    expect(mapContentPath('/pages', map)).toBe('/')
    expect(mapContentPath('/pages/home/', map)).toBe('/')
    expect(mapContentPath('/pages/parts/x', map)).toBeUndefined()
    expect(mapContentPath('/blog/a/b', map)).toBe('/news/a/b')
    expect(mapContentPath('/pagesx', map)).toBe('/pagesx')
    expect(mapContentPath('/a', {})).toBe('/a')
  })
  it('matches Nuxt page patterns', () => {
    for (const [pattern, path, expected] of [
      ['/articles/:slug()', '/articles/a', true],
      ['/articles/:slug()', '/articles/a/b', false],
      ['/articles/:slug()', '/articles', false],
      ['/:page()', '/pages/about', false],
      ['/:all(.*)*', '/any/depth/here', true],
      ['/:all(.*)*', '/', true],
      ['/docs/:all(.*)*', '/docs', true],
      ['/docs/:all(.*)*', '/doc', false],
      ['/:lang?/about', '/about', true],
      ['/:lang?/about', '/hi/about', true],
      ['/café', '/caf%C3%A9', true],
      ['/x-:id()', '/x-1', true],
      ['/', '/', true],
    ] as const)
      expect(pageMatches(pattern, path), `${pattern} ${path}`).toBe(expected)
  })
})

describe('404 log', () => {
  it('counts hits and keeps only the referring host', () => {
    const log = createNotFoundLog()
    log.record('/missing', 'https://a.test/private?token=1', 1)
    log.record('/missing', undefined, 2)
    expect(log.list()).toEqual([{ path: '/missing', count: 2, first: 1, last: 2, referrer: 'a.test' }])
  })
  it('ignores scanners but not real pages', () => {
    const log = createNotFoundLog()
    for (const p of ['/wp-login.php', '/.env', '/.git/config', '/a/xmlrpc.php', '/backup.zip', '/wp-admin/'])
      expect(log.record(p, undefined, 1), p).toBe(false)
    for (const p of ['/articles/what-is-php', '/environment', '/vendors', '/a.html', '/wp-guide'])
      expect(log.record(p, undefined, 1), p).toBe(true)
  })
  it('never grows past its limit and keeps the recent entries', () => {
    const log = createNotFoundLog({ maxEntries: 3 })
    for (let i = 0; i < 1000; i++) {
      log.record('/keep', undefined, i)
      log.record(`/n${i}`, undefined, i)
    }
    expect(log.list()).toHaveLength(3)
    expect(log.list().find(e => e.path === '/keep')?.count).toBe(1000)
  })
  it('scales sampled counts', () => {
    const log = createNotFoundLog({ sampleRate: 0.1, random: () => 0.05 })
    log.record('/a', undefined, 1)
    expect(log.list()[0]?.count).toBe(10)
  })
  it('ignores a broken referrer and very long paths', () => {
    const log = createNotFoundLog()
    log.record(`/${'x'.repeat(5000)}`, 'not a url', 1)
    expect(log.list()[0]?.path.length).toBe(300)
  })
  it('merges logs from several servers', () => {
    expect(mergeNotFound([[{ path: '/a', count: 2, first: 5, last: 6 }], [{ path: '/a', count: 3, first: 1, last: 9, referrer: 'r' }]]))
      .toEqual([{ path: '/a', count: 5, first: 1, last: 9, referrer: 'r' }])
  })
})

describe('trailing slash', () => {
  it('strips', () => {
    expect(slashTarget('/about/', 'strip')).toBe('/about')
    expect(slashTarget('/about///', 'strip')).toBe('/about')
    expect(slashTarget('/about', 'strip')).toBeUndefined()
    expect(slashTarget('/', 'strip')).toBeUndefined()
  })
  it('adds, but not to files', () => {
    expect(slashTarget('/about', 'add')).toBe('/about/')
    expect(slashTarget('/feed.xml', 'add')).toBeUndefined()
  })
  it('leaves system paths alone', () => {
    for (const p of ['/_nuxt/', '/api/x/', '/api/', '/cdn-cgi/a/', '/.well-known/x/'])
      expect(slashTarget(p, 'strip'), p).toBeUndefined()
    expect(slashTarget('/apiary/', 'strip')).toBe('/apiary')
  })
  it('cannot be turned into an open redirect', () => {
    for (const p of ['//evil.com/', '/\\evil.com/', '///evil.com//', '/%5Cevil.com/'])
      expect(new URL(slashTarget(p, 'strip')!, site()).host, p).toBe('s.test')
  })
})
const site = () => 'https://s.test'
