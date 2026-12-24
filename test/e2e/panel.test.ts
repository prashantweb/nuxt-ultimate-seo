import type { PanelState } from '../../src/devtools/panel'
import { existsSync } from 'node:fs'
import { get } from 'node:http'
import { networkInterfaces } from 'node:os'
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findBrowser, openBrowser } from '../../src/cli/browser'
import { cleanup, copyFixture, freePort, nuxt, root, serve } from './helpers'

afterAll(cleanup)
const edit = async (dir: string, change: (text: string) => string) => {
  const file = join(dir, 'nuxt.config.ts')
  await writeFile(file, change(await readFile(file, 'utf8')))
}

describe('panel on a development server', () => {
  let dir: string
  let url: string
  beforeAll(async () => {
    dir = await copyFixture()
    await mkdir(join(dir, 'public/images'), { recursive: true })
    await cp(join(root, 'test/fixtures/images/a.jpg'), join(dir, 'public/images/v.jpg'))
    await writeFile(join(dir, 'content/articles/1.vanilla.md'), '---\ntitle: Vanilla <b>bold</b>\ndescription: About vanilla\ndate: 2026-12-01\nkeyphrases: vanilla scent\npinImage: /images/v.jpg\ntargetBoard: Nots\n---\n# Vanilla\n\nText.\n')
    await edit(dir, text => text.replace('ultimateSeo: {\n    trailing', `hooks: {
    ready: async (nuxt) => {
      const tabs = []
      await nuxt.callHook('devtools:customTabs', tabs)
      console.log('TABS ' + JSON.stringify(tabs))
    },
  },
  ultimateSeo: {
    pinterest: { enabled: true, site: 'https://s.test', boards: ['Notes'], feeds: { enabled: true, from: 'all' } },
    trailing`))
    const port = await freePort()
    url = await serve(join(root, 'node_modules/.bin/nuxt'), ['dev', '--port', String(port), '--host', '0.0.0.0'], dir, port, { NUXT_IGNORE_LOCK: '1' })
    for (let i = 0; i < 120 && !(await fetch(url).catch(() => undefined))?.ok; i++)
      await new Promise(resolve => setTimeout(resolve, 500))
  })

  it('shows problems, pages, redirects and Pins', async () => {
    const data = await (await fetch(`${url}/__ultimate-seo/data`)).json() as PanelState
    expect(data.findings.map(f => f.code)).toEqual(expect.arrayContaining(['pin-board-unknown', 'pin-image-small']))
    expect(data.pages.map(p => p.path)).toContain('/articles/vanilla')
    expect(data.pages.find(p => p.path === '/articles/vanilla')).toMatchObject({ file: 'content/articles/1.vanilla.md', keyphrases: ['vanilla scent'] })
    expect(data.rules.some(r => r.from === '/old')).toBe(true)
    expect(data.pinterest!.feeds.map(f => f.board)).toEqual(['Notes', 'Nots'])
    expect(JSON.stringify(data)).not.toContain('test-token')
  })
  it('sees a changed file without a restart', async () => {
    const file = join(dir, 'content/articles/1.vanilla.md')
    await writeFile(file, (await readFile(file, 'utf8')).replace('targetBoard: Nots', 'targetBoard: Notes'))
    let codes: string[] = ['pin-board-unknown']
    for (let i = 0; i < 40 && codes.includes('pin-board-unknown'); i++) {
      await new Promise(resolve => setTimeout(resolve, 500))
      codes = (await (await fetch(`${url}/__ultimate-seo/data`)).json() as PanelState).findings.map(f => f.code)
    }
    expect(codes).not.toContain('pin-board-unknown')
  })
  it('opens the 404 log with the panel\'s own key only', async () => {
    await fetch(`${url}/missing-page`)
    const { key } = await (await fetch(`${url}/__ultimate-seo/data`)).json() as PanelState
    const read = (token?: string) => fetch(`${url}/_seo/404`, token ? { headers: { authorization: `Bearer ${token}` } } : {})
    expect(JSON.stringify(await (await read(key)).json())).toContain('/missing-page')
    expect((await read()).status).toBe(404)
    expect((await read('wrong')).status).toBe(404)
  })
  it('refuses others on the network, whatever they claim to be', async () => {
    const lan = Object.values(networkInterfaces()).flat().find(i => i && !i.internal && i.family === 'IPv4')?.address
    if (!lan)
      return
    for (const headers of [{}, { host: 'localhost' }, { 'x-forwarded-for': '127.0.0.1' }])
      expect(await new Promise(resolve => get(`${url.replace('127.0.0.1', lan)}/__ultimate-seo/data`, { headers }, (reply) => {
        reply.resume()
        resolve(reply.statusCode)
      }).on('error', reject => resolve(reject.message)))).toBe(403)
  })
  it('works in a real browser, and shows markup in titles as text', async () => {
    const browser = await openBrowser(findBrowser())
    try {
      const { html, errors } = await browser.read(`${url}/__ultimate-seo`)
      expect(errors).toEqual([])
      expect(html).toContain('aria-selected="true"')
      expect(html).toContain('Pin image only 40 pixels wide')
      expect(html).not.toContain('<p>Loading…</p></main>')
    }
    finally {
      await browser.close()
    }
  })
})

/** Every file a visitor can download, with its size. */
async function download(dir: string): Promise<{ bytes: number, text: string }> {
  const base = join(dir, '.output/public/_nuxt')
  let bytes = 0
  let text = ''
  for (const entry of await readdir(base, { recursive: true, withFileTypes: true })) {
    const file = join(entry.parentPath, entry.name)
    if (!entry.isFile() || !/\.(?:js|css)$/.test(entry.name))
      continue
    bytes += (await stat(file)).size
    text += await readFile(file, 'utf8')
  }
  return { bytes, text }
}

describe('what a build contains', () => {
  it('adds nothing to what visitors download, and leaves the panel out', async () => {
    const plain = await copyFixture()
    await edit(plain, text => text.replace('modules: [ultimateSeo, ', 'modules: ['))
    expect((await nuxt(plain)).code).toBe(0)
    const full = await copyFixture()
    const build = await nuxt(full)
    expect(build.code, build.output).toBe(0)
    const [before, after] = [await download(plain), await download(full)]
    expect(before.bytes).toBeGreaterThan(50_000)
    expect(after.bytes).toBe(before.bytes)
    expect(after.text).not.toMatch(/ultimate-seo/i)

    const server = join(full, '.output/server')
    for (const entry of await readdir(server, { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && /\.m?js$/.test(entry.name) && !entry.parentPath.includes('node_modules'))
        expect(await readFile(join(entry.parentPath, entry.name), 'utf8'), entry.name).not.toContain('__ultimate-seo')
    }
    const port = await freePort()
    const url = await serve('node', ['.output/server/index.mjs'], full, port, { PORT: String(port), HOST: '127.0.0.1' })
    expect((await fetch(`${url}/__ultimate-seo`)).status).toBe(404)
    expect((await fetch(`${url}/__ultimate-seo/data`)).status).toBe(404)
    // The log keeps its lock outside development.
    expect((await fetch(`${url}/_seo/404`)).status).toBe(404)
    expect(existsSync(join(full, '.output/public/__ultimate-seo'))).toBe(false)
    await rm(join(full, '.output'), { recursive: true })
  })
})
