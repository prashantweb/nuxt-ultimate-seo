import type { PinImageFact, PinReadOptions, PinSource } from '../../src/runtime/core'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fetchImages } from '../../src/cli/pins'
import { boardFeed, boardSlug, checkPinPages, checkPins, createManifest, diffManifests, guardCrawlers, parseCsv, pinCsvRows, pinImagePath, pinKey, pinSaveUrl, planFeeds, readImage, readPage, readPin, readVerifyCode, schedulePins, toCsv } from '../../src/runtime/core'

const site = 'https://s.test'
const options: PinReadOptions = { site, utm: { source: 'pinterest', medium: 'organic' } }
const pin = (path: string, front: Record<string, unknown> = {}, extra: Partial<PinReadOptions> = {}): PinSource =>
  readPin({ id: path.slice(1), path, title: `Title ${path}`, description: 'About it', front: { date: '2026-12-01', pinImage: `/images${path}.jpg`, targetBoard: 'Perfume Layering', ...front } }, { ...options, ...extra })
const codes = (...args: Parameters<typeof checkPins>) => checkPins(...args).map(f => f.code)
const fixture = (name: string) => new Uint8Array(readFileSync(join(import.meta.dirname, '../fixtures/images', name)))

describe('reading images', () => {
  it.each([['a.png', 'png'], ['a.jpg', 'jpeg'], ['progressive.jpg', 'jpeg'], ['sideways.jpg', 'jpeg'], ['lossy.webp', 'webp'], ['lossless.webp', 'webp'], ['x.webp', 'webp'], ['a.gif', 'gif'], ['a.bmp', 'bmp']])('%s', (file, type) => {
    expect(readImage(fixture(file))).toEqual({ type, width: 40, height: 60 })
  })
  it('names types it cannot measure, and never fails on damaged files', () => {
    expect(readImage(fixture('a.tif')).type).toBe('tiff')
    expect(readImage(fixture('a.avif')).type).toBe('avif')
    expect(readImage(new TextEncoder().encode('<?xml version="1.0"?><svg/>')).type).toBe('svg')
    expect(readImage(new TextEncoder().encode('<!doctype html><p>404')).type).toBe('unknown')
    for (const file of ['a.png', 'a.jpg', 'sideways.jpg', 'lossless.webp', 'a.gif', 'a.bmp']) {
      for (let size = 0; size < 60; size++)
        expect(() => readImage(fixture(file).slice(0, size))).not.toThrow()
    }
  })
})

describe('reading front matter', () => {
  it('uses Pin fields first and falls back to the page', () => {
    const made = pin('/articles/a', { pinTitle: 'Pin  title\n', secondaryBoards: ['Notes', 'Perfume Layering'], tags: ['vanilla', 'winter'], utmCampaign: 'x y' })
    expect(made.main).toEqual({ title: 'Pin title', description: 'About it', image: '/images/articles/a.jpg', board: 'Perfume Layering', keywords: ['vanilla', 'winter'] })
    expect(made.secondaryBoards).toEqual(['Notes'])
    expect(made.link).toBe('https://s.test/articles/a?utm_source=pinterest&utm_medium=organic&utm_campaign=x+y')
  })
  it('handles missing values, dates of every kind, own field names, base paths and slashes', () => {
    expect(readPin({ id: '1', path: '/', front: {} }, options)).toMatchObject({ date: '', variants: [], link: expect.stringContaining('utm_campaign=home') })
    expect(pin('/a', { date: new Date('2026-12-05') }).date).toBe('2026-12-05')
    expect(pin('/a', { date: 'soon' }).date).toBe('')
    expect(pin('/a', {}, { utm: false, slash: true, site: 'https://s.test/blog' }).link).toBe('https://s.test/blog/a/')
    expect(pin('/a', { cover: '/c.png' }, { fields: { image: 'cover', title: 't', description: 'd', board: 'b', secondaryBoards: 's', campaign: 'c', keywords: 'k', variants: 'v', date: 'date' } }).main).toMatchObject({ image: '/c.png', board: '' })
  })
  it('reads variants and lets them borrow from the main Pin', () => {
    const { variants } = pin('/a', { pins: [{ image: '/2.png', title: 'Two' }, 'junk', null, { image: '/3.png', board: 'Other' }] })
    expect(variants).toMatchObject([{ image: '/2.png', title: 'Two', board: 'Perfume Layering' }, { image: '/3.png', board: 'Other', title: 'Title /a' }])
  })
})

describe('board feeds', () => {
  it('writes standard tags only, one image each, and escapes text', () => {
    const xml = boardFeed([pin('/a', { pinTitle: 'Oud & <b>"rose"</b>\u0007', pinImage: '/images/a b.jpg' })], { site, name: 'S', board: 'Perfume Layering', self: '/pinterest/perfume-layering.xml' })
    expect(xml).toContain('<rss version="2.0"')
    expect(xml).toContain('<title>Oud &#38; &#60;b&#62;&#34;rose&#34;&#60;/b&#62;</title>')
    expect(xml).toContain('<media:content url="https://s.test/images/a%20b.jpg" medium="image"/>')
    expect(xml).toContain('<link>https://s.test/a?utm_source=pinterest&#38;utm_medium=organic&#38;utm_campaign=a</link>')
    expect(xml).toContain('<pubDate>Tue, 01 Dec 2026 00:00:00 GMT</pubDate>')
    expect(xml.match(/<(?:media:content|enclosure|image)\b/g)).toHaveLength(1)
    expect(xml).not.toMatch(/<pin:/)
  })
  it('keeps the guid when a page is renamed but keeps its id', () => {
    const guid = (path: string) => /<guid[^>]*>(.*?)<\/guid>/.exec(boardFeed([{ ...pin(path), id: 'art-1' }], { site, name: 'S', board: 'B', self: '/f.xml' }))![1]
    expect(guid('/old')).toBe(guid('/new'))
  })
  it('shortens long text without breaking an emoji', () => {
    const xml = boardFeed([pin('/a', { pinTitle: '🌸'.repeat(150), pinDescription: 'word '.repeat(150) })], { site, name: 'S', board: 'B', self: '/f.xml' })
    const [, title] = /<item><title>(.*?)<\/title>/.exec(xml)!
    expect([...title!].length).toBeLessThanOrEqual(100)
    expect(title).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
    expect(/<item>.*<description>(.*?)<\/description>/.exec(xml)![1]!.length).toBeLessThanOrEqual(500)
  })
  it('leaves out old, undated, future and unmapped pages', () => {
    const pins = [pin('/new', { date: '2026-12-20' }), pin('/newer', { date: '2026-12-22' }), pin('/old', { date: '2026-11-01' }), pin('/undated', { date: '' }), pin('/future', { date: '2027-05-01' }), pin('/noboard', { date: '2026-12-21', targetBoard: '' }), pin('/noimage', { date: '2026-12-21', pinImage: '' })]
    const [feed, ...rest] = planFeeds(pins, { from: '2026-12-15', today: '2026-12-23' })
    expect(rest).toEqual([])
    expect(feed!.pins.map(p => p.path)).toEqual(['/newer', '/new'])
    expect(planFeeds(pins, { from: 'all', today: '2026-12-23' })[0]!.pins).toHaveLength(4)
  })
  it('uses the main board only, unless asked', () => {
    const pins = [pin('/a', { secondaryBoards: ['Notes & Guides'] })]
    expect(planFeeds(pins, { from: 'all' }).map(f => f.slug)).toEqual(['perfume-layering'])
    expect(planFeeds(pins, { from: 'all', secondaryBoards: true }).map(f => f.slug)).toEqual(['notes-and-guides', 'perfume-layering'])
  })
  it('leaves out Pins that are already published, and keeps a feed ready for each known board', () => {
    const pins = [pin('/a'), pin('/b')]
    const feeds = planFeeds(pins, { from: 'all', boards: ['Perfume Layering', 'Empty'], done: new Set([pinKey('a', pins[0]!.main!)]) })
    expect(feeds.map(f => [f.slug, f.pins.map(p => p.path)])).toEqual([['empty', []], ['perfume-layering', ['/b']]])
    expect(boardFeed([], { site, name: 'S', board: 'Empty', self: '/f.xml' })).toContain('</channel></rss>')
  })
  it('makes a usable name from any board', () => {
    expect(boardSlug('  Spring & Clean Skin Scents ')).toBe('spring-and-clean-skin-scents')
    expect(boardSlug('इत्र गाइड')).toBe('इत्र-गाइड')
    expect(planFeeds([pin('/a', { targetBoard: '!!!' })], { from: 'all' })).toEqual([])
  })
})

describe('checking Pins', () => {
  const image = (fact: Partial<PinImageFact>) => ({ images: new Map([['/images/a.jpg', { type: 'jpeg' as const, width: 1000, height: 1500, found: true, ...fact }]]) })
  it('is quiet about a good Pin', () => {
    expect(codes([pin('/a')], { ...image({}), boards: ['Perfume Layering'], feeds: true })).toEqual([])
  })
  it.each([
    ['pin-image-ratio', { width: 1500, height: 1000 }],
    ['pin-image-ratio', { width: 1000, height: 2100 }],
    ['pin-image-small', { width: 400, height: 600 }],
    ['pin-image-type', { type: 'svg' as const, width: undefined, height: undefined }],
    ['pin-image-type', { type: 'avif' as const }],
    ['pin-image-heavy', { bytes: 21 * 1024 * 1024 }],
    ['pin-image-not-found', { found: false }],
  ])('%s', (code, fact) => {
    expect(codes([pin('/a')], image(fact))).toEqual([code])
  })
  it('allows any shape close to 2:3', () => {
    expect(codes([pin('/a')], image({ width: 1024, height: 1536 }))).toEqual([])
    expect(codes([pin('/a')], image({ width: 736, height: 1104 }))).toEqual([])
  })
  it('groups pages without a Pin image into one line', () => {
    const found = checkPins([pin('/a', { pinImage: '' }), pin('/b', { pinImage: '' })])
    expect(found.map(f => f.code)).toEqual(['pin-image-missing'])
    expect(found[0]!.message).toContain('/a, /b')
    expect(codes([pin('/about', { pinImage: '', date: '' })])).toEqual([])
  })
  it('finds missing and long text, boards that do not exist and two spellings', () => {
    expect(codes([pin('/a', { pinTitle: 'x'.repeat(101), pinDescription: 'x'.repeat(501), targetBoard: 'Perfum Layering' })], { boards: ['Perfume Layering'] })).toEqual(['pin-board-unknown', 'pin-title-long', 'pin-description-long'])
    expect(codes([pin('/a', { targetBoard: '' })])).toEqual(['pin-board-missing'])
    expect(codes([pin('/a'), pin('/b', { targetBoard: 'Perfume layering' })])).toEqual(['pin-board-spelling'])
    expect(codes([pin('/a', { targetBoard: 'Perfume Layering/Winter' })], { boards: ['Perfume Layering'] })).toEqual([])
  })
  it('finds one image used twice, by name or by content', () => {
    expect(codes([pin('/a'), pin('/b', { pinImage: '/images/a.jpg?v=2' })])).toEqual(['pin-image-shared'])
    const twin = { type: 'jpeg' as const, found: true, hash: 'same' }
    expect(codes([pin('/a'), pin('/b')], { images: new Map([['/images/a.jpg', twin], ['/images/b.jpg', twin]]) })).toEqual(['pin-image-copy'])
  })
})

describe('checking pages for Pinterest', () => {
  const page = (head: string, body = '<img src="/p.jpg" alt="x">') => readPage(`<html lang="en"><head>${head}</head><body>${body}</body></html>`, { url: `${site}/a` })
  const article = '<meta property="og:type" content="article"><meta property="og:title" content="T"><meta property="og:description" content="D">'
  const found = (...pages: ReturnType<typeof page>[]) => checkPinPages(pages).map(f => f.code)
  it('accepts a complete article and ignores other pages', () => {
    expect(found(page(article), page(''))).toEqual([])
  })
  it('finds articles without Rich Pin tags', () => {
    expect(checkPinPages([page('<script type="application/ld+json">{"@type":"BlogPosting"}</script>')])[0]!.message).toContain('og:type "article", og:title, og:description')
  })
  it('finds a page that refuses to be pinned', () => {
    expect(found(page('<meta name="pinterest" content="nopin" description="no">'))).toEqual(['pin-page-blocked'])
  })
  it('finds a page with nothing to save', () => {
    expect(found(page(article, '<img src="/p.jpg" data-pin-nopin="true" alt="">'))).toEqual(['pin-nothing-to-save'])
    // A wide preview image is often marked nopin on purpose, next to the real Pin image.
    expect(found(page(article, '<img src="/p.jpg" data-pin-nopin alt=""><img src="/q.jpg" alt="">'))).toEqual([])
  })
  it('reports Pinterestbot being blocked', () => {
    expect(guardCrawlers('User-agent: Pinterestbot\nDisallow: /', ['/a']).map(f => f.code)).toEqual(['pinterestbot-blocked'])
  })
})

describe('scheduling', () => {
  const base = { start: '2026-12-24', days: 30 }
  it('gives every page its first Pin before a second, newest first', () => {
    const { rows, waiting } = schedulePins([pin('/a', { date: '2026-12-01', pins: [{ image: '/a2.png' }] }), pin('/b', { date: '2026-12-10', pins: [{ image: '/b2.png' }] })], base)
    expect(rows.map(r => [r.publish, r.design.image])).toEqual([
      ['2026-12-24T18:00:00', '/images/b.jpg'],
      ['2026-12-25T18:00:00', '/images/a.jpg'],
      ['2026-12-31T18:00:00', '/b2.png'],
      ['2027-01-01T18:00:00', '/a2.png'],
    ])
    expect(waiting).toBe(0)
  })
  it('stays within 30 days and says what is left', () => {
    const { rows, waiting } = schedulePins(Array.from({ length: 40 }, (_, i) => pin(`/p${i}`)), { ...base, days: 90 })
    expect(rows).toHaveLength(30)
    expect(rows.at(-1)!.publish).toBe('2027-01-22T18:00:00')
    expect(waiting).toBe(10)
  })
  it('never exports a Pin twice, even after the page is renamed', () => {
    const first = schedulePins([{ ...pin('/old'), id: 'art-1' }], base).rows
    const ledger = { version: 1 as const, pins: first.map(r => ({ key: r.key, path: r.path, date: r.publish })) }
    expect(schedulePins([{ ...pin('/new', { pinImage: '/images/old.jpg?v=3' }), id: 'art-1' }], { ...base, ledger }).rows).toEqual([])
  })
  it('counts the gap from Pins exported earlier', () => {
    const ledger = { version: 1 as const, pins: [{ key: 'other', path: '/a', date: '2026-12-22' }] }
    expect(schedulePins([pin('/a')], { ...base, ledger }).rows[0]!.publish).toBe('2026-12-29T18:00:00')
  })
  it('leaves Pins to the feed when the feed publishes them', () => {
    const { rows } = schedulePins([pin('/a', { date: '2026-12-23', pins: [{ image: '/a2.png' }] }), pin('/b')], { ...base, inFeed: new Set(['a']) })
    expect(rows.map(r => [r.design.image, r.publish.slice(0, 10)])).toEqual([['/images/b.jpg', '2026-12-24'], ['/a2.png', '2026-12-30']])
  })
  it('skips what Pinterest would refuse, with a reason', () => {
    const { rows, skipped } = schedulePins([pin('/a', { targetBoard: '' }), pin('/b', { pinTitle: 'x'.repeat(101) }), pin('/c', { pins: [{ image: '/images/c.jpg' }] })], base)
    expect(rows.map(r => r.path)).toEqual(['/c'])
    expect(skipped.map(s => s.reason)).toEqual(['no board', 'title over 100 characters', 'the same image is listed twice'])
  })
  it('never lets an upload create a board by accident', () => {
    const { rows, skipped } = schedulePins([pin('/a', { targetBoard: 'Perfum Layering' }), pin('/b')], { ...base, boards: ['Perfume Layering'] })
    expect(rows.map(r => r.path)).toEqual(['/b'])
    expect(skipped[0]!.reason).toContain('Perfum Layering')
  })
  it('refuses bad dates and times', () => {
    expect(() => schedulePins([], { start: 'soon' })).toThrow('YYYY-MM-DD')
    expect(() => schedulePins([], { ...base, times: ['25:00'] })).toThrow('09:00')
    expect(() => schedulePins([], { ...base, times: [] })).toThrow('09:00')
  })
  it('writes Pinterest\'s columns and keeps text exactly as it is', () => {
    const { rows } = schedulePins([pin('/a', { pinTitle: '- 5 "warm", dry oils', tags: ['oud', 'rose'] })], base)
    const csv = parseCsv(toCsv(pinCsvRows(rows, site), true))
    expect(csv).toEqual([
      ['Title', 'Media URL', 'Pinterest board', 'Thumbnail', 'Description', 'Link', 'Publish date', 'Keywords'],
      ['- 5 "warm", dry oils', 'https://s.test/images/a.jpg', 'Perfume Layering', '', 'About it', 'https://s.test/a?utm_source=pinterest&utm_medium=organic&utm_campaign=a', '2026-12-24T18:00:00', 'oud, rose'],
    ])
  })
})

describe('small helpers', () => {
  it('builds a Save link', () => {
    const url = new URL(pinSaveUrl({ url: 'https://s.test/a?x=1&y=2', media: 'https://s.test/a.jpg', description: 'A & B' }))
    expect(url.origin + url.pathname).toBe('https://www.pinterest.com/pin/create/button/')
    expect(url.searchParams.get('url')).toBe('https://s.test/a?x=1&y=2')
    expect(url.searchParams.get('description')).toBe('A & B')
  })
  it('reads the claim code from a tag or on its own', () => {
    expect(readVerifyCode('<meta name="p:domain_verify" content="22f4432135000786"/>')).toBe('22f4432135000786')
    expect(readVerifyCode(' 22f4432135000786 ')).toBe('22f4432135000786')
    expect(() => readVerifyCode('"><script>')).toThrow('p:domain_verify')
  })
  it('finds the local file of an image', () => {
    expect(pinImagePath('/images/a%20b.jpg?v=1', site)).toBe('/images/a b.jpg')
    expect(pinImagePath('https://s.test/blog/a.jpg', 'https://s.test/blog')).toBe('/a.jpg')
    expect(pinImagePath('https://cdn.test/a.jpg', site)).toBeUndefined()
    expect(pinImagePath('/../../etc/passwd', site)).toBe('/etc/passwd')
  })
  it('treats a page sent instead of an image as missing', async () => {
    const reply = async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
    const { images } = await fetchImages([pin('/a')], site, site, reply as typeof fetch)
    expect(checkPins([pin('/a')], { images, live: true })).toMatchObject([{ code: 'pin-image-not-found', severity: 'error' }])
  })
  it('stops when a pinned page disappears', () => {
    const before = createManifest([{ id: '1', path: '/a', pinned: true }, { id: '2', path: '/b' }])
    expect(diffManifests(before, createManifest([])).findings.map(f => [f.code, f.severity])).toEqual([['pinned-url-removed', 'error'], ['url-removed', 'warn']])
  })
})
