import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { probeSite } from '../../src/cli/probe'
import { cleanup, copyFixture, freePort, hop, nuxt, serve } from './helpers'

const withSeo = async (extra: string) => {
  const dir = await copyFixture()
  const file = join(dir, 'nuxt.config.ts')
  await writeFile(file, (await readFile(file, 'utf8'))
    .replace(`modules: [ultimateSeo,`, `modules: [ultimateSeo, '@nuxtjs/seo',`)
    .replace('telemetry: false,', `telemetry: false, ogImage: { enabled: false }, ${extra}`))
  await rm(join(dir, 'public/robots.txt'))
  return dir
}

let url: string
beforeAll(async () => {
  const port = await freePort()
  const dir = await withSeo(`site: { url: 'http://127.0.0.1:${port}', name: 'Fixture', indexable: true }, robots: { blockAiBots: true },`)
  const build = await nuxt(dir)
  expect(build.code, build.output).toBe(0)
  url = await serve('node', ['.output/server/index.mjs'], dir, port, { PORT: String(port), HOST: '127.0.0.1' })
})
afterAll(cleanup)

describe('next to @nuxtjs/seo v6', () => {
  it('keeps its robots.txt, sitemap and llms.txt working', async () => {
    expect(await (await fetch(`${url}/robots.txt`)).text()).toMatch(/GPTBot/)
    expect(await (await fetch(`${url}/sitemap.xml`)).text()).toContain('<urlset')
    expect((await hop(`${url}/llms.txt`))[0]).toBe(200)
  })
  it('keeps our redirects working', async () => {
    expect(await hop(`${url}/old`)).toEqual([301, '/about'])
    expect(await hop(`${url}/about/`)).toEqual([301, '/about'])
    expect((await hop(`${url}/gone`))[0]).toBe(410)
  })
  it('has no errors when probed live', async () => {
    const { findings, listed } = await probeSite(url)
    expect(listed).toBeGreaterThan(0)
    expect(findings.filter(f => f.severity === 'error')).toEqual([])
  })
  it('stops the build when its settings block Googlebot', async () => {
    const dir = await withSeo(`site: { url: 'https://s.test', name: 'F', indexable: true }, robots: { groups: [{ userAgent: ['*'], disallow: ['/'] }] },`)
    const build = await nuxt(dir)
    expect(build.code).not.toBe(0)
    expect(build.output).toContain('The @nuxtjs/robots configuration stops Googlebot')
  })
})
