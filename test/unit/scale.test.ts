import type { PageRecord } from '../../src/runtime/core'
import { describe, expect, it } from 'vitest'
import { auditPages, buildLinkGraph, checkLeaks, checkLinks, checkPins, checkSchema, checkSpeed, compileRedirects, createManifest, createMatcher, diffManifests, findCannibalization, readPage, readPin, schedulePins, suggestLinks } from '../../src/runtime/core'

// A large blog. Limits are generous: they catch work that grows with the square of
// the number of pages, not a slow computer.
const COUNT = 5000
const site = 'https://s.test'
const words = 'vanilla oud amber musk cedar iris rose jasmine tonka leather tobacco saffron neroli fig pine moss clove honey smoke linen'.split(' ')
const word = (i: number) => words[i % words.length]!
const timed = <T>(limit: number, run: () => T): T => {
  const start = performance.now()
  const result = run()
  expect(performance.now() - start).toBeLessThan(limit)
  return result
}
const html = (i: number) => `<html lang="en"><head><title>${word(i)} ${word(i * 7)} guide ${i}</title><meta name="description" content="About ${i}"><link rel="canonical" href="${site}/articles/p${i}"><script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","@id":"${site}/articles/p${i}#a","headline":"${i}"}</script></head><body><main><h1>${word(i)} guide ${i}</h1>${Array.from({ length: 12 }, (_, k) => `<p>${word(i + k)} pairs with ${word(i * k + 3)} and lasts for hours on most skin types, as reader ${i} found.</p>`).join('')}<a href="/articles/p${(i + 1) % COUNT}">Next</a><a href="/articles/p${i * 3 % COUNT}">More</a></main></body></html>`

describe(`a site with ${COUNT} pages`, { timeout: 180_000 }, () => {
  const texts = Array.from({ length: COUNT }, (_, i) => html(i))
  let pages: PageRecord[]
  it('reads and checks every page', () => {
    pages = timed(20_000, () => texts.map((text, i) => readPage(text, { url: `${site}/articles/p${i}` })))
    timed(5000, () => auditPages({ site, pages, sitemap: pages.map(p => p.path), complete: true }))
    timed(5000, () => checkSchema(pages, { site }))
    timed(5000, () => checkSpeed(pages))
  })
  it('reports links', () => {
    const graph = timed(5000, () => buildLinkGraph(pages))
    timed(5000, () => checkLinks(pages, [], graph))
    timed(30_000, () => suggestLinks(pages, []))
    timed(10_000, () => findCannibalization(pages, []))
  })
  it('follows renames of the whole site and matches its redirects', () => {
    const entries = (folder: string) => Array.from({ length: COUNT }, (_, i) => ({ id: `id${i}`, path: `/${folder}/p${i}`, stable: true }))
    const diff = timed(5000, () => diffManifests(createManifest(entries('old')), createManifest(entries('new'))))
    expect(diff.redirects).toHaveLength(COUNT)
    const { rules } = timed(10_000, () => compileRedirects(diff.redirects))
    const matcher = createMatcher(rules)
    timed(2000, () => {
      for (let i = 0; i < COUNT; i++)
        expect(matcher.match(`/old/p${i}`)?.location).toBe(`/new/p${i}`)
    })
  })
  it('looks for 200 drafts in every file', () => {
    const drafts = Array.from({ length: 200 }, (_, i) => ({ path: `/articles/draft-${i}`, file: `articles/draft-${i}.md`, sample: `This sentence belongs to unpublished draft number ${i} and nothing else` }))
    const files = texts.map((text, i) => ({ name: `/articles/p${i}/index.html`, text }))
    files.push({ name: '/sitemap.xml', text: `<loc>${site}/articles/draft-7</loc>` })
    expect(timed(30_000, () => checkLeaks(files, drafts)).map(f => f.target)).toEqual(['/articles/draft-7'])
  })
  it('plans Pins', () => {
    const pins = Array.from({ length: COUNT }, (_, i) => readPin({ id: `id${i}`, path: `/articles/p${i}`, title: `T ${i}`, front: { date: '2026-12-01', pinImage: `/${i}.jpg`, targetBoard: word(i), pinDescription: 'D' } }, { site, utm: false }))
    timed(5000, () => checkPins(pins))
    expect(timed(5000, () => schedulePins(pins, { start: '2026-12-25' })).rows).toHaveLength(30)
  })
})
