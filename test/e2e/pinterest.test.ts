import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseCsv } from '../../src/runtime/core'
import { cleanup, copyFixture, freePort, nuxt, root, run, serve } from './helpers'

let dir: string
let url: string
let output: string
const cli = (...args: string[]) => run('node', [join(root, 'bin/cli.mjs'), ...args], dir)
const settings = (extra = '', feeds = `{ enabled: true, from: '2026-01-01' }`) => `pinterest: { enabled: true, site: 'https://s.test', boards: ['Perfume Layering', 'Notes'], verify: '<meta name="p:domain_verify" content="22f4432135000786"/>', feeds: ${feeds}, ${extra} },`
const configure = async (target: string, text: string) => {
  const file = join(target, 'nuxt.config.ts')
  await writeFile(file, (await readFile(file, 'utf8')).replace(/\n {4}pinterest: .*/, '').replace('ultimateSeo: {\n    trailing', `ultimateSeo: {\n    ${text}\n    trailing`))
}
const article = (title: string, front: string) => `---\ntitle: ${title}\ndescription: About ${title}\n${front}\n---\n# ${title}\n`

async function prepare() {
  const target = await copyFixture()
  await writeFile(join(target, 'content/articles/1.vanilla.md'), article('Vanilla', 'seoId: art-1\ndate: 2026-12-01\npinImage: /images/vanilla.jpg\npinTitle: "Vanilla & oud: 3 pairs"\ntargetBoard: Perfume Layering\npins:\n  - image: /images/vanilla-2.png\n    title: Vanilla for winter'))
  await writeFile(join(target, 'content/articles/2.oud.md'), article('Oud', 'date: 2025-06-01\npinImage: /images/oud.webp\ntargetBoard: Notes'))
  await writeFile(join(target, 'content/articles/3.secret.md'), article('Secret', 'draft: true\ndate: 2026-12-02\npinImage: /images/secret.jpg\ntargetBoard: Notes'))
  await writeFile(join(target, 'content/articles/4.later.md'), article('Later', 'date: 2999-01-01\npinImage: /images/later.jpg\ntargetBoard: Notes'))
  await mkdir(join(target, 'public/images'), { recursive: true })
  const images = join(root, 'test/fixtures/images')
  await cp(join(images, 'a.jpg'), join(target, 'public/images/vanilla.jpg'))
  await cp(join(images, 'a.png'), join(target, 'public/images/vanilla-2.png'))
  await cp(join(images, 'lossy.webp'), join(target, 'public/images/oud.webp'))
  await writeFile(join(target, 'app/pages/index.vue'), `<template><main><h1>Home</h1><PinSaveLink url="https://s.test/articles/vanilla?a=1&b=2" media="https://s.test/images/vanilla.jpg" description="Vanilla & oud" /></main></template>`)
  return target
}

beforeAll(async () => {
  expect((await run('npx', ['nuxt-module-build', 'build'], root)).code).toBe(0)
  dir = await prepare()
  await configure(dir, settings())
  const build = await nuxt(dir)
  output = build.output
  expect(build.code, output).toBe(0)
  const port = await freePort()
  url = await serve('node', ['.output/server/index.mjs'], dir, port, { PORT: String(port), HOST: '127.0.0.1' })
})
afterAll(cleanup)

describe('board feeds on a running site', () => {
  it('lists the feeds, checks the images, and leaves drafts out', async () => {
    expect(output).toContain('https://s.test/pinterest/perfume-layering.xml')
    expect(output).toContain('pin-image-small')
    expect(output).toContain('is not in the public folder: /images/later.jpg')
    expect(output).not.toContain('secret')
  })
  it('answers with a feed Pinterest can read', async () => {
    const reply = await fetch(`${url}/pinterest/perfume-layering.xml`)
    expect(reply.status).toBe(200)
    expect(reply.headers.get('content-type')).toContain('application/rss+xml')
    const xml = await reply.text()
    expect(xml).toContain('<title>Vanilla &#38; oud: 3 pairs</title>')
    expect(xml).toContain('https://s.test/articles/vanilla?utm_source=pinterest&#38;utm_medium=organic&#38;utm_campaign=vanilla')
    expect(xml).toContain('>art-1#perfume-layering</guid>')
    expect(xml.match(/<item>/g)).toHaveLength(1)
  })
  it('holds back pages dated in the future and before the start date', async () => {
    const xml = await (await fetch(`${url}/pinterest/notes.xml`)).text()
    expect(xml).not.toContain('<item>')
  })
  it('returns 404 for boards that do not exist', async () => {
    for (const file of ['nope.xml', 'notes', '%E0%A4%A.xml', '..%2Fsecret.xml'])
      expect((await fetch(`${url}/pinterest/${file}`)).status, file).toBeGreaterThanOrEqual(400)
  })
  it('puts the claim tag and a script-free Save link on the page', async () => {
    const html = await (await fetch(url)).text()
    expect(html).toContain('<meta name="p:domain_verify" content="22f4432135000786">')
    expect(html).toMatch(/<a href="https:\/\/www\.pinterest\.com\/pin\/create\/button\/\?url=https%3A%2F%2Fs\.test%2Farticles%2Fvanilla%3Fa%3D1%26b%3D2&amp;media=[^"]+" target="_blank" rel="noopener nofollow">/)
    expect(html).toContain('Save to Pinterest')
  })
})

describe('commands', () => {
  it('pins: checks images over the web', async () => {
    const { code, output } = await cli('pins', url)
    expect(code).toBe(1)
    expect(output).toContain('names a Pin image that does not load: /images/later.jpg')
    expect(output).not.toContain('names a Pin image that does not load: /images/oud.webp')
  })
  it('pins-csv: plans first, writes once, and never repeats a Pin', async () => {
    const plan = await cli('pins-csv')
    expect(plan.code, plan.output).toBe(0)
    expect(plan.output).toContain('Nothing was written')
    // The feed publishes the main Vanilla Pin, so only its second design is here.
    expect(plan.output).not.toContain('Vanilla & oud: 3 pairs')
    const write = await cli('pins-csv', '--write')
    expect(write.code, write.output).toBe(0)
    const rows = parseCsv(await readFile(join(dir, 'pinterest-upload.csv'), 'utf8'))
    expect(rows[0]!.slice(0, 3)).toEqual(['Title', 'Media URL', 'Pinterest board'])
    expect(rows.slice(1).map(r => r[1])).toEqual(expect.arrayContaining(['https://s.test/images/vanilla-2.png', 'https://s.test/images/oud.webp']))
    await rm(join(dir, 'pinterest-upload.csv'))
    expect((await cli('pins-csv')).output).toContain('No new Pins to plan')
  })
  it.each([[['--start', '2020-01-01'], 'tomorrow or later'], [['--start', '2999-01-01'], 'days away'], [['--days', '31'], 'from 1 to 30'], [['--times', '9am'], 'like 09:00']])('refuses %j', async (args, message) => {
    const result = await cli('pins-csv', ...args)
    expect(result.code).not.toBe(0)
    expect(result.output).toContain(message)
  })
})

describe('protecting addresses that Pins use', () => {
  it('stops the build when an exported page is renamed without a redirect, and accepts one', async () => {
    await cp(join(dir, 'content/articles/2.oud.md'), join(dir, 'content/articles/2.oud-wood.md'))
    await rm(join(dir, 'content/articles/2.oud.md'))
    const broken = await nuxt(dir)
    expect(broken.code).not.toBe(0)
    expect(broken.output).toContain('Pins point to /articles/oud')
    const file = join(dir, 'nuxt.config.ts')
    await writeFile(file, (await readFile(file, 'utf8')).replace('rules: [\n', `rules: [\n        { from: '/articles/oud', to: '/articles/oud-wood' },\n`))
    const fixed = await nuxt(dir)
    expect(fixed.code, fixed.output).toBe(0)
  })
})

describe('other set-ups', () => {
  it('writes the feeds as files for a static site under a base path', async () => {
    const target = await prepare()
    await configure(target, settings('', `{ enabled: true, from: 'all' }`))
    const file = join(target, 'nuxt.config.ts')
    await writeFile(file, (await readFile(file, 'utf8')).replace('telemetry: false,', `telemetry: false, app: { baseURL: '/blog/' },`))
    const build = await nuxt(target, 'generate')
    expect(build.code, build.output).toBe(0)
    const xml = await readFile(join(target, '.output/public/pinterest/notes.xml'), 'utf8')
      .catch(() => readFile(join(target, '.output/public/blog/pinterest/notes.xml'), 'utf8'))
    expect(xml).toContain('https://s.test/blog/articles/oud?')
    expect(xml).toContain('url="https://s.test/blog/images/oud.webp"')
    expect(xml).not.toContain('Later')
  })
  it('builds with a wrong board name, and says so', async () => {
    const target = await prepare()
    const file = join(target, 'content/articles/2.oud.md')
    await writeFile(file, (await readFile(file, 'utf8')).replace('targetBoard: Notes', 'targetBoard: Nots'))
    await configure(target, settings())
    const build = await nuxt(target)
    expect(build.code, build.output).toBe(0)
    expect(build.output).toMatch(/WARN\s+pin-board-unknown/)
  })
  it('stops repeating a Pin once it is recorded as published', async () => {
    const target = await prepare()
    await configure(target, settings('', `{ enabled: true, from: 'all' }`))
    expect((await nuxt(target)).output).toContain('Perfume Layering (1)')
    const done = (...args: string[]) => run('node', [join(root, 'bin/cli.mjs'), 'pins-done', ...args], target)
    expect((await done()).output).toContain('Choose what is already pinned')
    expect((await done('--page', '/nope')).code).not.toBe(0)
    expect((await done('--before', '2026-12-24')).output).toContain('Recorded 2 Pin(s)')
    expect((await done('--page', '/articles/vanilla/')).output).toContain('1 were there already')
    const again = await nuxt(target)
    expect(again.code, again.output).toBe(0)
    expect(again.output).toContain('Perfume Layering (0)')
  })
  it('explains a missing start date', async () => {
    const target = await prepare()
    await configure(target, settings('', '{ enabled: true }'))
    const build = await nuxt(target)
    expect(build.code).not.toBe(0)
    expect(build.output).toContain('pinterest.feeds.from')
  })
  it('says so when pages were cached before Pinterest was switched on', async () => {
    const target = await prepare()
    expect((await nuxt(target)).code).toBe(0)
    await configure(target, settings())
    expect((await nuxt(target)).output).toContain('Delete .data/content once')
  })
})
