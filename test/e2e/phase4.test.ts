import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findBrowser } from '../../src/cli/browser'
import { cleanup, copyFixture, freePort, nuxt, root, run, serve } from './helpers'

let dir: string
let url: string
const bin = join(root, 'bin/cli.mjs')
const cli = (args: string[], env = {}) => run('node', [bin, ...args], dir, env)

beforeAll(async () => {
  expect((await run('npx', ['nuxt-module-build', 'build'], root)).code).toBe(0)
  dir = await copyFixture()
  await writeFile(join(dir, 'content/articles/3.secret.md'), '---\ntitle: Secret\ndraft: true\n---\n\nThis unpublished paragraph is long enough to be recognised anywhere.\n')
  await writeFile(join(dir, 'app/pages/index.vue'), `<script setup>
const late = ref('')
useHead({ title: () => late.value || 'Home', link: [{ rel: 'canonical', href: () => 'https://s.test/' + late.value }] })
onMounted(() => setTimeout(() => { late.value = 'changed' }, 300))
</script>
<template><main><h1>Home</h1><NuxtLink to="/articles/vanilla">Vanilla</NuxtLink><NuxtLink to="/about">About</NuxtLink></main></template>`)
  const build = await nuxt(dir)
  expect(build.code, build.output).toBe(0)
  const port = await freePort()
  url = await serve('node', ['.output/server/index.mjs'], dir, port, { PORT: String(port), HOST: '127.0.0.1' })
})
afterAll(cleanup)

describe('leaks', () => {
  it('still knows the data files after a build from cache', async () => {
    const again = await nuxt(dir)
    expect(again.output).toMatch(/[1-9]\d* cached, 0 parsed/)
    expect(JSON.parse(await readFile(join(dir, '.data/ultimate-seo/site.json'), 'utf8'))).toMatchObject({ collections: ['articles'] })
  })
  it('finds a draft inside Nuxt Content\'s public data file, in the build and on the site', async () => {
    for (const target of ['.output/public', url]) {
      const { code, output } = await cli(['leaks', target])
      expect(code, output).toBe(1)
      expect(output).toMatch(/draft-public: The unpublished page articles\/3\.secret\.md can be read in public: .*sql_dump\.txt/)
      expect(output).toContain('Looked for 1 unpublished page(s)')
    }
  })
})

describe('ci', () => {
  it('fails, accepts known problems, then fails only on a new one', async () => {
    const args = ['ci', url]
    expect((await cli(args)).code).toBe(1)
    const update = await cli([...args, '--update'])
    expect(update.code, update.output).toBe(0)
    const summary = join(dir, 'summary.md')
    const known = await cli(args, { GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: summary })
    expect(known.code, known.output).toBe(0)
    expect(known.output).toMatch(/Passed: .* known/)
    expect(await readFile(summary, 'utf8')).toContain('### SEO checks')

    const file = join(dir, 'seo-baseline.json')
    const saved = JSON.parse(await readFile(file, 'utf8')) as { findings: { code: string }[] }
    await writeFile(file, JSON.stringify({ ...saved, findings: saved.findings.filter(f => f.code !== 'draft-public') }))
    const fresh = await cli(args, { GITHUB_ACTIONS: 'true' })
    expect(fresh.code).toBe(1)
    expect(fresh.output).toContain('::error title=draft-public::')
    expect(fresh.output).toContain('Failed:')
  })
  it('fails when there was nothing to check, even with --update', async () => {
    const empty = ['ci', '.output/public', '--site', 'https://s.test']
    expect((await cli(empty)).output).toContain('pages-unread')
    expect((await cli([...empty, '--update', '--baseline', 'other.json'])).code).toBe(1)
  })
  it('explains a missing address and a damaged baseline', async () => {
    expect((await cli(['ci', '.output/public'])).output).toContain('--site')
    await writeFile(join(dir, 'bad.json'), '{"version":7}')
    expect((await cli(['ci', url, '--baseline', 'bad.json'])).output).toContain('not a baseline file')
  })
})

describe('hydrated', () => {
  it('sees changes that JavaScript makes after a delay, in a real browser', async () => {
    findBrowser()
    const { code, output } = await cli(['hydrated', url, '--max', '3'])
    expect(output).toContain('JavaScript changes the canonical address of / from https://s.test/ to https://s.test/changed')
    expect(output).toContain('rendered-title')
    expect(output).toMatch(/Compared \d+ page/)
    expect(output).not.toContain('rendered-canonical: JavaScript changes the canonical address of /about')
    expect(code).toBe(1)
  })
  it('explains a wrong browser path', async () => {
    expect((await cli(['hydrated', url, '--browser', '/nowhere/chrome'])).output).toContain('No browser was found at /nowhere/chrome')
  })
})

describe('mcp', () => {
  it('answers over stdio, writes nothing else there, and stops with its input', async () => {
    const child = spawn('node', [bin, 'mcp', url], { cwd: dir })
    let out = ''
    child.stdout.on('data', d => out += d)
    const closed = new Promise<number | null>(resolve => child.once('close', resolve))
    child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}\n')
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
    child.stdin.write('{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"trace_redirect","arguments":{"path":"/old"}}}\n')
    child.stdin.end('{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"check_page","arguments":{"path":"/about"}}}\n')
    expect(await closed).toBe(0)
    const replies = out.trim().split('\n').map(l => JSON.parse(l) as { id: number, result: { content?: { text: string }[] } })
    expect(replies.map(r => r.id).sort()).toEqual([1, 2, 3])
    expect(replies.find(r => r.id === 2)!.result.content![0]!.text).toContain('"to": "/about"')
    expect(replies.find(r => r.id === 3)!.result.content![0]!.text).toContain('"path": "/about"')
  })
})

describe('search-console', () => {
  it('reads an export', async () => {
    await writeFile(join(dir, 'Pages.csv'), `Top pages,Clicks,Impressions,CTR,Position\nhttps://s.test/a,3,500,0.6%,9.1\n`)
    expect((await cli(['search-console', 'Pages.csv'])).output).toContain('position 9.1 with 500 views')
  })
})
