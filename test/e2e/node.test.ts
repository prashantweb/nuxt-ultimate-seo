import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { probeSite } from '../../src/cli/probe'
import { cleanup, copyFixture, freePort, hop, nuxt, serve } from './helpers'

let dir: string
let url: string
beforeAll(async () => {
  dir = await copyFixture()
  const build = await nuxt(dir)
  expect(build.code, build.output).toBe(0)
  const port = await freePort()
  url = await serve('node', ['.output/server/index.mjs'], dir, port, { PORT: String(port), HOST: '127.0.0.1' })
})
afterAll(cleanup)

const log = async () => (await fetch(`${url}/_seo/404`, { headers: { authorization: 'Bearer test-token' } })).json() as Promise<{ entries: { path: string, count: number, referrer?: string }[] }>

describe('redirects on a Node server', () => {
  it.each([
    ['/old', 301, '/about'],
    ['/old/', 301, '/about'],
    ['/old?utm_source=x', 301, '/about?utm_source=x'],
    ['/blog/vanilla', 301, '/articles/vanilla'],
    ['/2024/oud', 301, '/articles/oud'],
    ['/from-csv', 301, '/about'],
    ['/partner', 301, 'https://example.org/x'],
    ['/gone', 410, null],
    ['/about/', 301, '/about'],
    ['/about/?a=1', 301, '/about?a=1'],
  ])('%s', async (path, status, location) => {
    expect(await hop(url + path)).toEqual([status, location])
  })
  it.each(['/', '/about', '/articles/vanilla'])('leaves %s alone', async (path) => {
    expect((await hop(url + path))[0]).toBe(200)
  })
  it('stays on the site for //evil.com/', async () => {
    const [, location] = await hop(`${url}//evil.com/`)
    if (location)
      expect(new URL(location, url).host).toBe(new URL(url).host)
  })
  it('keeps the body of a POST through a 308 and never redirects a POST with 301', async () => {
    const reply = await fetch(`${url}/form`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"a":1}' })
    expect(await reply.json()).toEqual({ method: 'POST', body: { a: 1 } })
    expect((await hop(`${url}/old`, { method: 'POST' }))[0]).not.toBe(301)
  })
})

describe('404 log', () => {
  it('counts each missing page once and ignores scanners, 410s and real pages', async () => {
    await fetch(`${url}/missing-one`, { headers: { referer: 'https://ref.test/secret?x=1', accept: 'text/html' } })
    await fetch(`${url}/missing-one`)
    await fetch(`${url}/api/nothing-here`)
    await fetch(`${url}/articles/nope`, { headers: { accept: 'text/html' } })
    await fetch(`${url}/wp-login.php`)
    await fetch(`${url}/gone`)
    await fetch(`${url}/about`)
    await new Promise(r => setTimeout(r, 200))
    const { entries } = await log()
    expect(Object.fromEntries(entries.map(e => [e.path, e.count]))).toMatchObject({ '/missing-one': 2, '/articles/nope': 1 })
    expect(entries.map(e => e.path)).not.toEqual(expect.arrayContaining(['/wp-login.php']))
    expect(entries.map(e => e.path)).not.toEqual(expect.arrayContaining(['/gone']))
    expect(entries.some(e => e.path.startsWith('/api/'))).toBe(false)
    expect(entries.find(e => e.path === '/missing-one')?.referrer).toBe('ref.test')
  })
  it('hides itself without the right token', async () => {
    expect((await hop(`${url}/_seo/404`))[0]).toBe(404)
    expect((await hop(`${url}/_seo/404`, { headers: { authorization: 'Bearer wrong' } }))[0]).toBe(404)
  })
})

describe('visitor pages', () => {
  it('ship no module code or redirect rules', async () => {
    const html = await (await fetch(url)).text()
    const files = [...new Set([...html.matchAll(/\/_nuxt\/[\w./-]+\.js/g)].map(m => m[0]))]
    expect(files.length).toBeGreaterThan(0)
    const code = html + (await Promise.all(files.map(async f => (await fetch(url + f)).text()))).join('')
    expect(code).not.toMatch(/ultimate-?seo|from-csv|test-token/i)
  })
})

describe('live probe', () => {
  it('reads the running site and reports the missing sitemap', async () => {
    const { findings } = await probeSite(url)
    const codes = findings.map(f => f.code)
    expect(codes).toContain('sitemap-empty')
    // Pages are then found through links.
    expect(codes).not.toContain('sitemap-unavailable')
    expect(codes).not.toContain('soft-404-site')
    expect(codes).not.toContain('slash-duplicate')
  })
})

describe('moved pages', () => {
  const manifest = () => readFile(join(dir, 'seo-urls.json'), 'utf8').then(JSON.parse)
  const accept = async () => {
    const pending = JSON.parse(await readFile(join(dir, '.data/ultimate-seo/pending.json'), 'utf8'))
    await writeFile(join(dir, 'seo-urls.json'), JSON.stringify(pending.manifest))
  }

  it('redirects a renamed file with a fixed seoId, even when other files come from the cache', async () => {
    await rename(join(dir, 'content/articles/1.vanilla.md'), join(dir, 'content/articles/1.vanilla-guide.md'))
    const build = await nuxt(dir)
    expect(build.code, build.output).toBe(0)
    expect(build.output).toContain('/articles/vanilla -> /articles/vanilla-guide')
    expect(build.output).toMatch(/2 cached, 1 parsed/)
    expect((await manifest()).entries.map((e: { path: string }) => e.path)).toContain('/articles/vanilla')
    await accept()
    expect((await manifest()).entries.map((e: { path: string }) => e.path)).toEqual(['/articles/oud', '/articles/vanilla-guide'])
  })
  it('keeps the redirect in later builds', async () => {
    const build = await nuxt(dir)
    expect(build.code, build.output).toBe(0)
    expect((await manifest()).redirects).toEqual([{ from: '/articles/vanilla', to: '/articles/vanilla-guide', status: 301 }])
    const port = await freePort()
    const second = await serve('node', ['.output/server/index.mjs'], dir, port, { PORT: String(port), HOST: '127.0.0.1' })
    expect(await hop(`${second}/articles/vanilla`)).toEqual([301, '/articles/vanilla-guide'])
    expect((await hop(`${second}/articles/vanilla-guide`))[0]).toBe(200)
    // A section rule still sends visitors to the first address, which then moves on.
    expect(await hop(`${second}/blog/vanilla`)).toEqual([301, '/articles/vanilla'])
  })
  it('warns, without guessing, when a deleted page has no redirect', async () => {
    await rm(join(dir, 'content/articles/2.oud.md'))
    const build = await nuxt(dir)
    expect(build.output).toContain('/articles/oud is gone and has no redirect')
  })
  it('skips the manifest when Nuxt Content has pages the module never saw', async () => {
    await rm(join(dir, '.data/ultimate-seo'), { recursive: true })
    const build = await nuxt(dir)
    expect(build.code, build.output).toBe(0)
    expect(build.output).toContain('The URL manifest was skipped')
  })
})

describe('content that is not where Nuxt Content says', () => {
  const setup = async (config: string) => {
    const copy = await copyFixture()
    await mkdir(join(copy, 'content/pages'), { recursive: true })
    await writeFile(join(copy, 'content/pages/contact.md'), '---\ntitle: Contact\n---\nText\n')
    await writeFile(join(copy, 'app/pages/[page].vue'), '<template><main>Page</main></template>')
    const file = join(copy, 'content.config.ts')
    await writeFile(file, (await readFile(file, 'utf8')).replace('draft: z.boolean().optional()', 'draft: z.boolean().default(true)'))
    // Vanilla says it is published; Oud says nothing, so the schema hides it.
    await writeFile(join(copy, 'content/articles/1.vanilla.md'), '---\ntitle: Vanilla\ndraft: false\n---\nText\n')
    await writeFile(join(copy, 'content/pages/contact.md'), '---\ntitle: Contact\ndraft: false\n---\nText\n')
    const nuxtConfig = join(copy, 'nuxt.config.ts')
    await writeFile(nuxtConfig, (await readFile(nuxtConfig, 'utf8')).replace(`trailingSlash: 'strip',`, `trailingSlash: 'strip', ${config}`))
    const build = await nuxt(copy)
    expect(build.code, build.output).toBe(0)
    return { build, paths: (JSON.parse(await readFile(join(copy, 'seo-urls.json'), 'utf8')).entries as { path: string }[]).map(e => e.path) }
  }
  it('leaves it out with advice, and respects drafts set by the schema', async () => {
    const { build, paths } = await setup('')
    expect(paths).toEqual(['/articles/vanilla'])
    expect(build.output).toContain('content-without-page')
  })
  it('uses the real address when told', async () => {
    const { build, paths } = await setup(`manifest: { paths: { '/pages/**': '/**' } },`)
    expect(paths).toEqual(['/articles/vanilla', '/contact'])
    expect(build.output).not.toContain('content-without-page')
  })
})

describe('builds that must fail', () => {
  it('stops on a redirect loop', async () => {
    const copy = await copyFixture()
    await writeFile(join(copy, 'redirects.csv'), 'from,to\n/x,/y\n/y,/x\n')
    const build = await nuxt(copy)
    expect(build.code).not.toBe(0)
    expect(build.output).toContain('redirect-loop')
  })
  it('stops when robots.txt blocks Googlebot, unless the site is hidden on purpose', async () => {
    const copy = await copyFixture()
    await writeFile(join(copy, 'public/robots.txt'), 'User-agent: *\nDisallow: /\n')
    const build = await nuxt(copy)
    expect(build.code).not.toBe(0)
    expect(build.output).toContain('googlebot-blocked')
    const staging = await nuxt(copy, 'build', { NUXT_SITE_ENV: 'staging' })
    expect(staging.code, staging.output).toBe(0)
  })
})
