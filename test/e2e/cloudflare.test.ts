import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cleanup, copyFixture, freePort, hop, nuxt, root, serve } from './helpers'

let dir: string
let url: string
beforeAll(async () => {
  dir = await copyFixture()
  const config = join(dir, 'nuxt.config.ts')
  await writeFile(config, (await readFile(config, 'utf8'))
    .replace('nitro: {', 'nitro: { prerender: { routes: ["/about"] },'))
  const build = await nuxt(dir, 'build', { NITRO_PRESET: 'cloudflare_module' })
  expect(build.code, build.output).toBe(0)
  const port = await freePort()
  await writeFile(join(dir, 'wrangler.json'), JSON.stringify({
    name: 'fixture',
    main: '.output/server/index.mjs',
    compatibility_date: '2026-12-01',
    compatibility_flags: ['nodejs_compat'],
    assets: { directory: '.output/public', binding: 'ASSETS' },
    d1_databases: [{ binding: 'DB', database_name: 'x', database_id: 'x' }],
  }))
  url = await serve(join(root, 'node_modules/.bin/wrangler'), ['dev', '--port', String(port), '--ip', '127.0.0.1', '--local', '-c', 'wrangler.json'], dir, port, { WRANGLER_SEND_METRICS: 'false', CI: '1' })
})
afterAll(cleanup)

describe('redirects on Cloudflare Workers', () => {
  it('writes _redirects', async () => {
    const text = await readFile(join(dir, '.output/public/_redirects'), 'utf8')
    expect(text).toContain('/blog/* /articles/:splat 301')
    expect(text).not.toContain('/gone')
  })
  it.each([
    ['/old', 301, '/about'],
    ['/old/', 301, '/about'],
    ['/old?utm_source=x', 301, '/about?utm_source=x'],
    ['/blog/vanilla', 301, '/articles/vanilla'],
    ['/2024/oud', 301, '/articles/oud'],
    ['/partner', 301, 'https://example.org/x'],
    ['/gone', 410, null],
    ['/articles/vanilla/', 301, '/articles/vanilla'],
  ])('%s', async (path, status, location) => {
    expect(await hop(url + path)).toEqual([status, location])
  })
  it('serves a prerendered page at its plain address', async () => {
    expect(await hop(`${url}/about`)).toEqual([200, null])
    const [status, location] = await hop(`${url}/about/`)
    expect([301, 307]).toContain(status)
    expect(location).toBe('/about')
  })
  it('logs a 404 without crashing the Worker', async () => {
    expect((await hop(`${url}/missing-one`, { headers: { accept: 'text/html' } }))[0]).toBe(404)
    const reply = await fetch(`${url}/_seo/404`, { headers: { authorization: 'Bearer test-token' } })
    const { entries } = await reply.json() as { entries: { path: string }[] }
    expect(entries.map(e => e.path)).toContain('/missing-one')
  })
})
