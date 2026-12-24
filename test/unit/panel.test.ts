import type { PanelState } from '../../src/devtools/panel'
import { createServer, get } from 'node:http'
import { createApp, toNodeListener } from 'h3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { page } from '../../src/devtools/page'
import { createPanelHandler, inspect, isLocal } from '../../src/devtools/panel'
import { compileRedirects } from '../../src/runtime/core'

const { rules } = compileRedirects([{ from: '/old', to: '/new' }, { from: '/gone', status: 410 }])
const state: PanelState = { version: '1', base: '/', findings: [], pages: [{ path: '/a', title: 'A', file: 'content/a.md', keyphrases: ['oud wood'], pinned: false }], rules, notFound: true, key: 'k' }
const app = createApp()
app.use('/__ultimate-seo', createPanelHandler(async () => state))
const server = createServer(toNodeListener(app))
let url: string
beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/__ultimate-seo`
})
afterAll(() => server.close())
const send = (query: string, body = '<h1>x</h1>') => fetch(`${url}/inspect?${query}`, { method: 'POST', body })

describe('panel server', () => {
  it('serves the page with a policy that blocks other sites', async () => {
    for (const address of [url, `${url}/`]) {
      const reply = await fetch(address)
      expect(reply.headers.get('content-type')).toContain('text/html')
      expect(reply.headers.get('content-security-policy')).toMatch(/default-src 'none'.*frame-ancestors 'self'/)
      expect(await reply.text()).toBe(page)
    }
  })
  it('follows redirects without asking the site', async () => {
    const trace = async (path: string) => (await fetch(`${url}/trace?path=${encodeURIComponent(path)}`)).json()
    expect(await trace('/old/')).toEqual({ loop: false, hops: [{ status: 301, to: '/new', rule: '/old' }] })
    expect(await trace('/gone')).toMatchObject({ hops: [{ status: 410, to: '' }] })
    expect(await trace('/a')).toEqual({ loop: false, hops: [] })
  })
  it('refuses addresses that are not paths, and unknown requests', async () => {
    for (const path of ['', 'x', '//evil.test', `/${'a'.repeat(3000)}`])
      expect((await fetch(`${url}/trace?path=${encodeURIComponent(path)}`)).status, path).toBe(400)
    for (const query of ['', 'path=/a', 'path=//e.test&origin=http://x.test', 'path=/a&origin=file:///etc', 'path=/a&origin=http://x.test/path'])
      expect((await send(query)).status, query).toBe(400)
    expect((await fetch(`${url}/nope`)).status).toBe(404)
    expect((await fetch(`${url}/data`, { method: 'DELETE' })).status).toBe(404)
  })
  it('checks a page with the keyphrases of its file', async () => {
    const info = await (await send('path=/a&origin=http://127.0.0.1:3000', '<title>T</title><main><h1>Hi</h1><p>Some words about oud wood.</p></main>')).json() as ReturnType<typeof inspect>
    expect(info).toMatchObject({ path: '/a', title: 'T', headings: [{ level: 1, text: 'Hi' }] })
    expect(info.advice.checks.some(c => c.message.includes('oud wood'))).toBe(true)
  })
})

describe('who may read the panel', () => {
  it.each([
    ['127.0.0.1', 'localhost:3000', true],
    ['::1', '[::1]:3000', true],
    ['::ffff:127.0.0.1', 'shop.localhost:3000', true],
    ['192.168.1.20', 'localhost:3000', false],
    ['127.0.0.1', 'evil.test:3000', false],
    ['127.0.0.1', 'localhost.evil.test', false],
    ['127.0.0.1', '127.0.0.1.evil.test', false],
    ['127.0.0.1', undefined, false],
    [undefined, 'localhost', false],
  ])('%s asking for %s', (address, host, allowed) => {
    expect(isLocal(address, host)).toBe(allowed)
  })
  it('refuses a borrowed name on every address of the panel', async () => {
    const { port } = server.address() as { port: number }
    for (const path of ['', '/data', '/trace?path=/old']) {
      const status = await new Promise(resolve => get({ port, host: '127.0.0.1', path: `/__ultimate-seo${path}`, headers: { host: 'evil.test' } }, (reply) => {
        reply.resume()
        resolve(reply.statusCode)
      }))
      expect(status, path).toBe(403)
    }
  })
})

describe('page inspection', () => {
  it('does not take the public canonical for a mistake while developing', () => {
    const info = inspect('<html lang="en"><head><title>A page</title><meta name="description" content="About it"><link rel="canonical" href="https://s.test/a"></head><body><main><h1>A</h1></main></body></html>', '/a', [], 'http://localhost:3000')
    expect(info.site).toBe('https://s.test')
    expect(info.findings.map(f => f.code).filter(c => c.startsWith('canonical'))).toEqual([])
  })
  it('survives empty and broken pages', () => {
    expect(() => inspect('', '/', [], 'http://localhost:3000')).not.toThrow()
    expect(() => inspect('<link rel=canonical href="http://["><script type="application/ld+json">{', '/x?y=1', [], 'http://localhost:3000')).not.toThrow()
  })
})

describe('panel page', () => {
  it('writes text only, so a page title cannot run code in the panel', () => {
    expect(page).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/)
  })
  it('loads nothing from outside', () => {
    expect(page).not.toMatch(/(?:src|href)="|https?:\/\//)
  })
})
