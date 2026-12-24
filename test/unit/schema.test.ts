import { describe, expect, it } from 'vitest'
import { checkSchema, readPage } from '../../src/runtime/core'

const site = 'https://s.test'
const now = Date.parse('2026-12-23')
const page = (path: string, ...data: unknown[]) => readPage(data.map(d => `<script type="application/ld+json">${JSON.stringify(d)}</script>`).join(''), { url: site + path })
const ctx = '@context'
const run = (...pages: ReturnType<typeof page>[]) => checkSchema(pages, { site, now })
const codes = (data: object, path = '/a') => run(page(path, { [ctx]: 'https://schema.org', ...data })).map(f => f.code)
const person = { '@type': 'Person', 'name': 'A', 'url': `${site}/me` }

describe('schema graph', () => {
  it('accepts a linked graph with a circle', () => {
    expect(codes({ '@graph': [
      { '@type': 'WebPage', '@id': `${site}/a#page`, 'mainEntity': { '@id': `${site}/a#art` } },
      { '@type': 'Article', '@id': `${site}/a#art`, 'mainEntityOfPage': { '@id': `${site}/a#page` }, 'author': { '@id': `${site}/#me` } },
      { ...person, '@id': `${site}/#me` },
    ] })).toEqual([])
  })
  it('finds references to nothing, and to another page only', () => {
    const graph = (id: string) => ({ [ctx]: 'https://schema.org', '@type': 'WebPage', '@id': `${site}/a#p`, 'publisher': { '@id': id } })
    expect(run(page('/a', graph(`${site}/#org`)))[0]?.message).toContain('not described anywhere')
    expect(run(page('/a', graph(`${site}/#org`)), page('/', { [ctx]: 'https://schema.org', '@type': 'Organization', '@id': `${site}/#org`, 'name': 'O' }))[0]?.message).toContain('on another page')
    expect(run(page('/a', graph('https://www.wikidata.org/wiki/Q1')))).toEqual([])
    expect(run(page('/a', graph('_:b0')))).toEqual([])
  })
  it('resolves references across separate script blocks', () => {
    expect(run(page('/a', { [ctx]: 'x', '@type': 'WebPage', 'publisher': { '@id': `${site}/#o` } }, { [ctx]: 'x', '@type': 'Organization', '@id': `${site}/#o`, 'name': 'O' }))).toEqual([])
  })
  it('finds one id used for two things', () => {
    expect(codes({ '@graph': [{ '@type': 'Person', '@id': '#x', 'name': 'a' }, { '@type': 'Organization', '@id': '#x', 'name': 'b' }] })).toContain('schema-id-conflict')
  })
  it('survives odd values', () => {
    for (const data of [null, [], 'text', 5, { '@graph': null }, { '@type': null }, { '@type': 'Article', 'author': [null, 5] }, { '@type': 'constructor' }, { '@type': 'BreadcrumbList', 'itemListElement': [null] }])
      expect(() => run(page('/a', data)), JSON.stringify(data)).not.toThrow()
  })
  it('stops on very deep input', () => {
    let deep: object = {}
    for (let i = 0; i < 3000; i++) deep = { x: deep }
    const started = performance.now()
    run(page('/a', deep))
    expect(performance.now() - started).toBeLessThan(500)
  })
})

describe('schema content', () => {
  it('reports retired types once, as information', () => {
    const faq = { [ctx]: 'x', '@type': 'FAQPage', 'mainEntity': [] }
    const found = run(page('/a', faq), page('/b', faq))
    expect(found.map(f => [f.code, f.severity])).toEqual([['schema-retired', 'info']])
    expect(found[0]?.message).toContain('2 page(s)')
  })
  it('checks what Google requires', () => {
    expect(codes({ '@type': 'Product', 'name': 'x' })).toEqual(['schema-required'])
    expect(codes({ '@type': 'Product', 'name': 'x', 'offers': { '@type': 'Offer', 'price': 1 } })).toEqual([])
    expect(codes({ '@type': 'VideoObject', 'name': 'x', 'thumbnailUrl': '', 'uploadDate': '2026-01-01' })).toEqual(['schema-required'])
    expect(codes({ '@type': 'https://schema.org/Recipe', 'name': 'x' })).toEqual(['schema-required'])
  })
  it('checks breadcrumbs, allowing the last step to have no address', () => {
    const list = (...items: object[]) => codes({ '@type': 'BreadcrumbList', 'itemListElement': items })
    expect(list({ '@type': 'ListItem', 'position': 1, 'name': 'H', 'item': site }, { '@type': 'ListItem', 'position': 2, 'name': 'A' })).toEqual([])
    expect(list({ '@type': 'ListItem', 'position': 1, 'item': { '@id': site, 'name': 'H' } })).toEqual([])
    expect(list({ '@type': 'ListItem', 'position': 1, 'name': 'H' }, { '@type': 'ListItem', 'position': 2, 'name': 'A' })).toEqual(['schema-breadcrumb'])
  })
  it('checks authors', () => {
    expect(codes({ '@type': 'Article' })).toEqual(['schema-author-missing'])
    expect(codes({ '@type': 'Article', 'author': { '@type': 'Organization', 'name': 'O' } })).toEqual(['schema-author-organisation'])
    expect(codes({ '@type': 'Article', 'author': { '@type': 'Person', 'name': 'P' } })).toEqual(['schema-author-link'])
    expect(codes({ '@type': 'Article', 'author': [person, { '@type': 'Organization', 'name': 'O' }] })).toEqual([])
  })
  it('checks dates and addresses', () => {
    const article = { '@type': 'Article', 'author': person }
    expect(codes({ ...article, datePublished: '12/05/2026' })).toEqual(['schema-date'])
    expect(codes({ ...article, datePublished: '2026-05-02', dateModified: '2026-05-01' })).toEqual(['schema-date-order'])
    expect(codes({ ...article, dateModified: '2027-05-01' })).toEqual(['schema-date-future'])
    expect(codes({ ...article, image: '/a.png' })).toEqual(['schema-relative-url'])
  })
  it('notices a missing context', () => {
    expect(run(page('/a', { '@type': 'Person', 'name': 'x' })).map(f => f.code)).toEqual(['schema-no-context'])
  })
})
