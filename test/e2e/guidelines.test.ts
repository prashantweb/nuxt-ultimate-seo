import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findBrowser } from '../../src/cli/browser'
import { cleanup, copyFixture, freePort, nuxt, root, run, serve } from './helpers'

let dir: string
let live: string
let next: string
const cli = (...args: string[]) => run('node', [join(root, 'bin/cli.mjs'), ...args], dir)
const start = async (from: string) => {
  const port = await freePort()
  return serve('node', ['.output/server/index.mjs'], from, port, { PORT: String(port), HOST: '127.0.0.1' })
}
const home = (extra: string, script = '') => `<script setup>
useSeoMeta({ title: 'Home of the scents', description: 'Everything we wore this week.' })
${script}
</script>
<template><main><h1>Home of the scents</h1><NuxtLink to="/articles/vanilla">Notes on vanilla</NuxtLink> <NuxtLink to="/articles/oud">Notes on oud</NuxtLink> <NuxtLink to="/about">About the authors</NuxtLink>${extra}</main></template>`

beforeAll(async () => {
  expect((await run('npx', ['nuxt-module-build', 'build'], root)).code).toBe(0)
  dir = await copyFixture()
  await writeFile(join(dir, 'app/pages/index.vue'), home('<div class="grid" style="width: 900px">Too wide for a phone</div>', `onMounted(() => { history.pushState({}, '', location.href); history.pushState({}, '', location.href) })`))
  const first = await nuxt(dir)
  expect(first.code, first.output).toBe(0)
  live = await start(dir)

  const copy = await copyFixture()
  await writeFile(join(copy, 'app/pages/index.vue'), home('', `useHead({ meta: [{ name: 'robots', content: 'noindex' }] })`))
  const config = join(copy, 'nuxt.config.ts')
  await writeFile(config, (await readFile(config, 'utf8')).replace('  ultimateSeo: {\n    trailing', `  seo: { redirects: { '/old': { to: '/elsewhere', addedAt: '2026-12-01' } } },\n  ultimateSeo: {\n    failOnError: false,\n    trailing`))
  const second = await nuxt(copy)
  expect(second.code, second.output).toBe(0)
  expect(second.output).toMatch(/redirect-two-owners: \/old is in ultimateSeo\.redirects and in seo\.redirects, with different results/)
  next = await start(copy)
})
afterAll(cleanup)

describe('compare', () => {
  it('stops a release that would leave search, and passes one that changes nothing', async () => {
    const bad = await cli('compare', next, live)
    expect(bad.code, bad.output).toBe(1)
    expect(bad.output).toContain('release-noindex: / would disappear from search')
    const same = await cli('compare', live, live)
    expect(same.code, same.output).toBe(0)
    expect(same.output).toMatch(/Compared \d+ page\(s\).*0 errors, 0 warnings, 0 notes/)
  })
  it('fails when a side cannot be read', async () => {
    const { code, output } = await cli('compare', live, 'http://127.0.0.1:9')
    expect(code).toBe(1)
    expect(output).not.toMatch(/Compared/)
  })
})

describe('crawlers', () => {
  it('asks as each crawler and says that it only imitates them', async () => {
    const { code, output } = await cli('crawlers', live)
    expect(code, output).toBe(0)
    expect(output).toMatch(/Asked \d+ time\(s\) under 6 crawler names.*only imitate/)
  })
})

describe('report', () => {
  it('goes through every rule, with a browser, and writes a page', async () => {
    findBrowser()
    const { output } = await cli('report', live, '--html', 'seo-report.html')
    expect(output).toMatch(/adds 2 step\(s\) to the browser history before anyone clicks/)
    expect(output).toMatch(/\/ is \d+ pixels wider than a phone screen, starting with <div\.grid>/)
    expect(output).toMatch(/The home page names no icon, and \/favicon\.ico is not an image/)
    expect(output).toMatch(/NOT TESTED Everything loads over https/)
    expect(output).toMatch(/\d+ of \d+ rules passed, \d+ to improve, \d+ to fix, \d+ not tested\./)
    const page = await readFile(join(dir, 'seo-report.html'), 'utf8')
    expect(page).toContain('<meta name="robots" content="noindex">')
    expect(page).toContain('https://developers.google.com/search/docs/essentials/spam-policies')
  })
  it('does not pretend to have used a browser', async () => {
    const { output } = await cli('report', live, '--rendered', '0')
    expect(output).toMatch(/NOT TESTED Content does not depend on JavaScript/)
    expect(output).toContain('opened 0 in a browser')
  })
})
