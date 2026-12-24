import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { probeSite } from '../../src/cli/probe'
import { png } from '../benchmark/site'

const O = 'https://s.test'
type Route = (url: URL, agent: string) => { status?: number, body?: string | Uint8Array, headers?: Record<string, string> } | undefined
const requests: string[] = []
const fake = (route: Route): typeof fetch => async (input, init) => {
  const url = new URL(String(input))
  requests.push(`${init?.method ?? 'GET'} ${url.href}`)
  const reply = route(url, new Headers(init?.headers).get('user-agent') ?? '') ?? (url.pathname === '/icon.png' ? { body: png(96, 96) } : { status: 404 })
  return new Response((reply.body ?? '') as BodyInit, { status: reply.status ?? 200, headers: reply.headers })
}
const html = (path: string, extra = '') => `<meta name="viewport" content="width=device-width"><link rel="icon" href="/icon.png"><title>T ${path}</title><meta name="description" content="D ${path}"><link rel="canonical" href="${O}${path}"><h1>x</h1><p>${Array.from({ length: 50 }, (_, i) => `${path.slice(1) || 'home'}${i}`).join(' ')}</p>${extra}`
const map = (...paths: string[]) => `<urlset>${paths.map(p => `<url><loc>${O}${p}</loc></url>`).join('')}</urlset>`
const codes = async (route: Route) => (await probeSite(O, { fetch: fake(route) })).findings.map(f => f.code)

describe('probe', () => {
  it('passes a healthy site and only sends GET', async () => {
    requests.length = 0
    expect(await codes((u) => {
      if (u.pathname === '/robots.txt')
        return { body: `User-agent: *\nAllow: /\nSitemap: ${O}/sitemap.xml` }
      if (u.pathname === '/sitemap.xml')
        return { body: map('/', '/a') }
      if (u.pathname === '/a/')
        return { status: 301, headers: { location: '/a' } }
      if (['/', '/a'].includes(u.pathname))
        return { body: html(u.pathname) }
    })).toEqual([])
    expect(requests.every(r => r.startsWith('GET https://s.test/'))).toBe(true)
  })
  it('finds pages that load with and without a slash', async () => {
    const { findings } = await probeSite(O, { fetch: fake((u) => {
      if (u.pathname === '/sitemap.xml')
        return { body: map('/a', '/b') }
      if (['/', '/a', '/a/', '/b'].includes(u.pathname))
        return { body: html(u.pathname) }
      if (u.pathname === '/b/')
        return { body: html('/b') }
    }) })
    const found = findings.find(f => f.code === 'slash-duplicate')
    expect(found?.message).toMatch(/^2 page\(s\).*1 of those copies name themselves/)
  })
  it('reads linked pages that the sitemap leaves out, but not files or closed areas', async () => {
    const link = (...to: string[]) => to.map(t => `<a href="${t}">${t.slice(1)} notes</a>`).join('')
    const { findings, pages } = await probeSite(O, { fetch: fake((u) => {
      if (u.pathname === '/robots.txt')
        return { body: `User-agent: *\nDisallow: /admin\nSitemap: ${O}/sitemap.xml` }
      if (u.pathname === '/sitemap.xml')
        return { body: map('/') }
      if (u.pathname === '/')
        return { body: html('/', link('/deep', '/data', '/admin/users')) }
      if (u.pathname === '/deep')
        return { body: html('/deep').replace(/<title>.*?<\/title>/, ''), headers: { 'content-type': 'text/html' } }
      if (u.pathname === '/data')
        return { body: '{"a":1}', headers: { 'content-type': 'application/json' } }
      if (u.pathname === '/admin/users')
        return { body: html('/admin/users').replace(/<title>.*?<\/title>/, '') }
    }) })
    expect(pages.map(p => p.path)).toEqual(['/', '/deep'])
    expect(findings.filter(f => f.code === 'title-missing').map(f => f.target)).toEqual(['/deep'])
    expect(findings.find(f => f.code === 'sitemap-incomplete')?.target).toBe('/deep')
  })
  it('finds a site that answers 200 for everything', async () => {
    expect(await codes(u => ({ body: u.pathname === '/sitemap.xml' ? map('/') : html('/') }))).toEqual(expect.arrayContaining(['soft-404-site', 'robots-is-html']))
  })
  it('follows a gzipped sitemap index and ignores other hosts', async () => {
    const { listed, findings } = await probeSite(O, { fetch: fake((u) => {
      if (u.pathname === '/sitemap.xml')
        return { body: `<sitemapindex><sitemap><loc>${O}/1.xml.gz</loc></sitemap><sitemap><loc>https://evil.test/2.xml</loc></sitemap><sitemap><loc>${O}/sitemap.xml</loc></sitemap></sitemapindex>` }
      if (u.pathname === '/1.xml.gz')
        return { body: gzipSync(map('/a').replace('</urlset>', '<url><loc>https://other.test/x</loc></url><url><loc>/relative</loc></url></urlset>')) }
      if (['/', '/a'].includes(u.pathname))
        return { body: html(u.pathname) }
    }) })
    expect(listed).toBe(1)
    expect(findings.map(f => f.code)).toEqual(expect.arrayContaining(['sitemap-other-host', 'sitemap-bad-url']))
  })
  it('reports tracking canonicals, a server error on robots.txt and a blocked Googlebot', async () => {
    expect(await codes((u, agent) => {
      if (u.pathname === '/robots.txt')
        return { status: 503 }
      if (u.pathname === '/sitemap.xml')
        return { body: map('/') }
      if (u.pathname === '/')
        return /Googlebot/.test(agent) ? { status: 403 } : { body: html(`/${u.search}`) }
    })).toEqual(expect.arrayContaining(['robots-unavailable', 'canonical-tracking', 'googlebot-treated-differently']))
  })
  describe('a preview or local copy', () => {
    const copy = (base: string, headers = {}): Parameters<typeof probeSite> => [base, { fetch: fake((u) => {
      if (u.origin !== new URL(base).origin)
        throw new Error(`left the copy: ${u.href}`)
      if (u.pathname === '/robots.txt')
        return { body: `User-agent: *\nAllow: /\nSitemap: ${O}/sitemap.xml` }
      if (u.pathname === '/sitemap.xml')
        return { body: map('/', '/a') }
      if (['/', '/a'].includes(u.pathname))
        return { body: html(u.pathname, '<a href="/a">a</a>'), headers }
    }) }]
    it('reads every page of a local copy and never requests the public site', async () => {
      const { listed, pages, findings } = await probeSite(...copy('http://127.0.0.1:8788'))
      expect(listed).toBe(2)
      expect(pages.map(p => p.path)).toEqual(['/', '/a'])
      expect(pages[0]?.links).toEqual(['/a'])
      expect(findings.map(f => f.code)).toEqual(['copy-of-site'])
    })
    it('accepts a hidden preview and warns about a public one', async () => {
      const hidden = await probeSite(...copy('https://abc.site.pages.dev', { 'x-robots-tag': 'noindex, nofollow' }))
      expect(hidden.findings.map(f => f.code)).toEqual(['copy-of-site', 'copy-hidden'])
      const open = await probeSite(...copy('https://abc.site.pages.dev'))
      expect(open.findings.map(f => f.code)).toEqual(['copy-of-site', 'copy-indexable'])
    })
    it('still reports a live site whose canonicals name another host', async () => {
      const [base, options] = copy('https://www.s.test.example')
      expect((await probeSite(base, options)).findings.map(f => f.code)).toEqual(expect.arrayContaining(['canonical-other-site', 'sitemap-empty']))
      expect((await probeSite(base, { ...options, site: O })).listed).toBe(2)
    })
  })
  it('keeps going when one page cannot be read', async () => {
    const { findings, pages } = await probeSite(O, { fetch: fake((u) => {
      if (u.pathname === '/sitemap.xml')
        return { body: map('/a', '/b') }
      if (u.pathname === '/a')
        throw new Error('timeout')
      if (['/', '/b'].includes(u.pathname))
        return { body: html(u.pathname) }
    }) })
    expect(findings.map(f => f.code)).toContain('page-unreachable')
    expect(pages.map(p => p.path)).toContain('/b')
  })
})

describe('sites under a path', () => {
  const site = 'https://s.test'
  const asked: string[] = []
  const serve = (routes: Record<string, string | [number, string]>) => (async (input: string | URL) => {
    const { pathname } = new URL(input)
    asked.push(pathname)
    const hit = routes[pathname]
    if (hit === undefined)
      return new Response('', { status: 404 })
    if (typeof hit === 'string')
      return new Response(hit)
    return new Response(null, { status: hit[0], headers: { location: hit[1] } })
  }) as typeof fetch
  const page = (path: string, links = '') => `<html lang="en"><title>${path}</title><link rel="canonical" href="${site}${path}"><main><h1>x</h1>${links}</main></html>`
  const codes = (r: { findings: { code: string }[] }) => r.findings.map(f => f.code)

  it('reads only the site it was given, through its own sitemap or links', async () => {
    const routes = { '/shop': page('/shop', '<a href="/shop/a">A</a><a href="/blog">Other site</a><a href="/shopping">Not ours</a>'), '/shop/a': page('/shop/a'), '/blog': page('/blog'), '/shopping': page('/shopping') }
    for (const address of [`${site}/shop`, `${site}/shop/`])
      expect((await probeSite(address, { fetch: serve(routes) })).pages.map(p => p.path)).toEqual(['/shop', '/shop/a'])
    const listed = await probeSite(`${site}/shop`, { fetch: serve({ ...routes, '/shop/sitemap.xml': `<urlset><url><loc>${site}/shop/a</loc></url><url><loc>${site}/blog</loc></url></urlset>` }) })
    expect(listed.pages.map(p => p.path)).toEqual(['/shop', '/shop/a'])
    expect(asked).toContain('/robots.txt')
  })
  it('fails when the first page is not there, instead of passing with nothing read', async () => {
    const result = await probeSite(site, { fetch: serve({ '/shop': page('/shop') }) })
    expect(result.findings).toContainEqual(expect.objectContaining({ code: 'start-unavailable', severity: 'error' }))
  })
  it('follows a home page that sends visitors to their language', async () => {
    const result = await probeSite(site, { fetch: serve({ '/': [302, '/en'], '/en': page('/en', '<a href="/en/a">A</a>'), '/en/a': page('/en/a') }) })
    expect(codes(result)).not.toContain('start-unavailable')
    expect(result.pages.map(p => p.path)).toEqual(expect.arrayContaining(['/en', '/en/a']))
  })
  it('does not follow a home page that goes round in circles or off the site', async () => {
    expect(codes(await probeSite(site, { fetch: serve({ '/': [302, '/x'], '/x': [302, '/'] }) }))).toContain('start-unavailable')
    asked.length = 0
    expect(codes(await probeSite(site, { fetch: serve({ '/': [302, 'https://other.test/'] }) }))).toContain('start-unavailable')
  })
  it('finds the app when the top of the host only points to it', async () => {
    const result = await probeSite(site, { fetch: serve({ '/': [302, '/shop/'], '/shop': `${page('/shop', '<a href="/shop/a">A</a>')}<script>window.__NUXT__.config={app:{baseURL:"/shop/",buildId:"x"}}</script>`, '/shop/': `<script>window.__NUXT__.config={app:{baseURL:"/shop/"}}</script>`, '/shop/a': page('/shop/a') }) })
    expect(result.address).toBe(`${site}/shop`)
    expect(result.pages.map(p => p.path)).toEqual(['/shop', '/shop/a'])
  })
  it('reports links to pages that fail, in and out of the sitemap', async () => {
    const respond = (async (input: string | URL) => {
      const { pathname } = new URL(input)
      if (pathname === '/broken')
        return new Response('', { status: 500 })
      if (pathname === '/dead')
        throw new TypeError('connection reset')
      if (pathname === '/')
        return new Response(page('/', '<a href="/broken">1</a><a href="/gone">2</a><a href="/dead">3</a><a href="/about">4</a>'))
      if (pathname === '/about')
        return new Response(page('/about', '<a href="/gone">2</a>'))
      if (pathname === '/sitemap.xml')
        return new Response(`<urlset><url><loc>${site}/about</loc></url></urlset>`)
      return new Response('', { status: 404 })
    }) as typeof fetch
    const { findings } = await probeSite(site, { fetch: respond })
    expect(findings).toContainEqual(expect.objectContaining({ code: 'link-error', target: '/broken', severity: 'error' }))
    expect(findings).toContainEqual(expect.objectContaining({ code: 'link-broken', target: '/gone', severity: 'warn', message: expect.stringContaining('/ and 1 more') }))
    expect(findings).toContainEqual(expect.objectContaining({ code: 'page-unreachable', target: '/dead', severity: 'error' }))
    expect(findings.filter(f => f.target === '/about' && f.code.startsWith('link-'))).toEqual([])
  })
})
