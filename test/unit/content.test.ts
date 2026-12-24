import { describe, expect, it } from 'vitest'
import { buildLinkGraph, checkLinks, findCannibalization, readPage, scoreContent, sentences, stem, suggestLinks, syllables, words } from '../../src/runtime/core'

const site = 'https://s.test'
const page = (path: string, body: string, o: { title?: string, lang?: string, desc?: string } = {}) =>
  readPage(`<html lang="${o.lang ?? 'en-GB'}"><title>${o.title ?? path}</title><meta name="description" content="${o.desc ?? ''}"><body><nav><a href="/menu">Menu</a></nav><main>${body}</main><footer><a href="/legal">Legal</a></footer></body></html>`, { url: site + path })
const status = (p: ReturnType<typeof page>, id: string, phrases: string[] = []) => scoreContent(p, phrases).checks.find(c => c.id === id)?.status

describe('main content', () => {
  it('keeps menus out and does not split words at entities', () => {
    const p = page('/a', '<h2>Don&rsquo;t</h2><p>It&#8217;s <b>bo</b>ld.<br>Next</p><ul><li>One</li></ul>')
    expect(p.blocks).toEqual([{ tag: 'h2', text: 'Don’t' }, { tag: 'p', text: 'It’s bold.' }, { tag: 'p', text: 'Next' }, { tag: 'li', text: 'One' }])
    expect(p.anchors.map(a => [a.path, a.content])).toEqual([['/menu', false], ['/legal', false]])
  })
  it('falls back to the body without <main>, and keeps an article header', () => {
    const p = readPage('<header>Logo</header><article><header><h1>T</h1></header><p>Text</p></article><footer>F</footer>', { url: site })
    expect(p.blocks.map(b => b.text)).toEqual(['T', 'Text'])
  })
  it('copes with unclosed tags', () => {
    expect(readPage('<main><p>One<p>Two<li>Three', { url: site }).blocks.map(b => b.text)).toEqual(['One', 'Two', 'Three'])
  })
})

describe('language', () => {
  it('joins word forms without joining different words', () => {
    for (const [a, b] of [['perfumes', 'perfume'], ['layering', 'layer'], ['layered', 'layers'], ['berries', 'berry'], ['boxes', 'box'], ['spraying', 'sprays'], ['stopped', 'stop']])
      expect(stem(a!), a).toBe(stem(b!))
    expect(stem('glass')).toBe('glass')
    expect(stem('citrus')).toBe('citrus')
    expect(stem('string')).toBe('string')
    expect(stem('note')).not.toBe(stem('nothing'))
  })
  it('splits Hindi and Japanese', () => {
    expect(words('इत्र की खुशबू', 'hi')).toEqual(['इत्र', 'की', 'खुशबू'])
    expect(sentences('यह पहला है। यह दूसरा है।', 'hi')).toHaveLength(2)
    expect(words('香水の選び方', 'ja').length).toBeGreaterThan(1)
  })
  it('handles an invalid language code', () => {
    expect(() => words('a b', 'not a lang!')).not.toThrow()
  })
  it('counts syllables roughly right', () => {
    expect(['cat', 'perfume', 'bergamot', 'layered'].map(syllables)).toEqual([1, 2, 3, 2])
  })
})

describe('content score', () => {
  const long = (s: string, n: number) => Array.from({ length: n }, () => `<p>${s}</p>`).join('')
  it('finds keyphrases in any word form', () => {
    const p = page('/a', '<p>Layering perfumes is easy.</p><p>Start light.</p>', { title: 'How to layer a perfume', desc: 'Layer your perfumes.' })
    for (const id of ['phrase-title', 'phrase-opening', 'phrase-description', 'phrase-present-0'])
      expect(status(p, id, ['layer perfume']), id).toBe('good')
  })
  it('punishes stuffing and never rewards repetition', () => {
    const once = page('/a', `<p>Vanilla perfume is warm.</p>${long('Some other text about scent and skin goes here for a while.', 20)}`)
    const stuffed = page('/a', long('Vanilla perfume is vanilla perfume.', 20))
    expect(status(once, 'phrase-present-0', ['vanilla perfume'])).toBe('good')
    expect(status(stuffed, 'phrase-stuffing-0', ['vanilla perfume'])).toBe('poor')
  })
  it('checks at most five keyphrases', () => {
    const report = scoreContent(page('/a', '<p>x</p>'), ['a1', 'b1', 'c1', 'd1', 'e1', 'f1'])
    expect(report.checks.filter(c => c.id.startsWith('phrase-present'))).toHaveLength(5)
    expect(report.checks.find(c => c.id === 'phrase-limit')?.status).toBe('improve')
  })
  it('checks for a direct answer after a question', () => {
    const answer = '<p>Apply two sprays to warm skin and wait a full minute before dressing.</p>'
    expect(status(page('/a', `<h2>How much should I use?</h2>${answer}`), 'answer-first')).toBe('good')
    expect(status(page('/a', '<h2>How much should I use?</h2><h3>Intro</h3>'), 'answer-first')).toBe('poor')
    expect(status(page('/a', '<h2>What is in the kit?</h2><ul><li>Vial</li></ul>'), 'answer-first')).toBe('good')
    // A topic, not a question.
    expect(status(page('/a', '<h2>What to record in every entry</h2><h3>Date</h3>'), 'answer-first')).toBeUndefined()
  })
  it('spots long sentences, passive voice and skipped headings', () => {
    const wordy = `${'word '.repeat(30)}end.`
    expect(status(page('/a', long(wordy, 6)), 'sentence-length')).toBe('poor')
    expect(status(page('/a', long('The bottle was opened by him.', 6)), 'passive-voice')).toBe('poor')
    expect(status(page('/a', long('She is tired and we need speed.', 6)), 'passive-voice')).toBe('good')
    expect(status(page('/a', '<h1>a</h1><h2>b</h2><h4>c</h4>'), 'heading-order')).toBe('improve')
  })
  it('asks only articles for a publication date', () => {
    const text = long('Ten plain words sit here in this short simple line.', 40)
    expect(status(page('/tool', text), 'date')).toBeUndefined()
    expect(status(page('/post', `${text}<script type="application/ld+json">{"@type":"Article"}</script>`), 'date')).toBe('improve')
  })
  it('names the headings that jump', () => {
    expect(scoreContent(page('/a', '<h1>a</h1><h3>Card title</h3>')).checks.find(c => c.id === 'heading-order')?.message).toBe('Headings jump from H1 to H3, before "Card title".')
  })
  it('skips English-only checks for other languages', () => {
    const ids = scoreContent(page('/a', long('यह एक सरल वाक्य है।', 6), { lang: 'hi' }), ['सरल वाक्य']).checks
    expect(ids.map(c => c.id)).not.toContain('reading-ease')
    // Six matches in a short text: found, and rightly called repetitive.
    expect(ids.find(c => c.id === 'phrase-stuffing-0')?.message).toContain('6 times')
  })
  it('handles an empty page', () => {
    expect(scoreContent(page('/a', ''), ['x'])).toMatchObject({ words: 0 })
  })
  it('does not score a page too short to judge', () => {
    expect(scoreContent(page('/a', '<p>Two words</p>'))).not.toHaveProperty('score')
    expect(scoreContent(page('/a', long('Ten plain words sit here in this short simple line.', 12))).score).toBeGreaterThan(0)
  })
})

describe('link graph', () => {
  const pages = [
    page('/', '<a href="/a">Vanilla guide</a>'),
    page('/a', '<a href="/b/">read more</a><a href="/a">self</a><a href="/b" rel="nofollow">b</a>'),
    page('/b', '<a href="/c">C page</a>'),
    page('/c', '<a href="/d">D page</a>'),
    page('/d', '<a href="/e">E page</a>'),
    page('/e', ''),
    page('/menu', ''),
    page('/lost', ''),
  ]
  it('measures depth and inbound links', () => {
    const graph = buildLinkGraph(pages)
    expect(graph.get('/')?.depth).toBe(0)
    expect(graph.get('/e')?.depth).toBe(5)
    expect(graph.get('/lost')?.depth).toBeUndefined()
    expect(graph.get('/b')).toMatchObject({ fromContent: 1, anchors: { 'read more': 1, 'b': 1 } })
    expect(graph.get('/menu')).toMatchObject({ fromContent: 0, fromAnywhere: 7 })
    expect(graph.get('/a')?.outgoing).toBe(1)
  })
  it('gives link advice as opinion only', () => {
    const found = checkLinks(pages, [{ path: '/menu', cornerstone: true }])
    expect(found.map(f => f.code)).toEqual(expect.arrayContaining(['links-orphan', 'links-menu-only', 'links-deep', 'links-nofollow', 'links-cornerstone']))
    expect(found.every(f => f.evidence === 'heuristic' && f.severity !== 'error')).toBe(true)
  })
  it('spots pages reached only through vague text', () => {
    expect(checkLinks([page('/', '<a href="/x">Read more &rarr;</a>'), page('/x', '')]).map(f => f.code)).toContain('links-generic-text')
  })
  it('does not hang on a circle', () => {
    expect(buildLinkGraph([page('/', '<a href="/a">a</a>'), page('/a', '<a href="/">h</a>')]).size).toBe(2)
  })
})

describe('link suggestions', () => {
  const filler = '<p>This paragraph talks about skin, weather and patience, and it goes on for a while so the page has enough running text to carry a link.</p>'.repeat(5)
  const guide = page('/vanilla', `<p>Vanilla is warm and sweet. It suits winter evenings and amber blends.</p>${filler}`, { title: 'Vanilla perfume guide' })
  const amber = (link = 'vanilla perfume guide') => page('/amber', `<p>Amber is warm and resinous, and a ${link} can help with winter blends.</p>${filler}`, { title: 'Amber notes' })
  const label = page('/seasonal', '<p>Winter</p>', { title: 'Seasonal' })
  it('finds words that already sit in a sentence', () => {
    expect(suggestLinks([guide, amber(), label])[0]).toMatchObject({ from: '/amber', to: '/vanilla', reason: 'phrase', phrase: 'Vanilla perfume guide' })
  })
  it('leaves already linked pages out', () => {
    expect(suggestLinks([guide, amber('<a href="/vanilla/">vanilla perfume guide</a>'), label]).some(s => s.from === '/amber' && s.to === '/vanilla')).toBe(false)
  })
  it('ignores labels, one-word titles and pages without real text', () => {
    const badge = page('/post', `<p>Seasonal</p><p>Vanilla perfume guide</p>${filler}`, { title: 'A post about patience' })
    const found = suggestLinks([guide, label, badge])
    expect(found.filter(s => s.reason === 'phrase')).toEqual([])
    expect(found.some(s => s.from === '/seasonal')).toBe(false)
    const word = page('/w', `<p>We wear this seasonal scent when the leaves begin to fall.</p>${filler}`, { title: 'Leaves' })
    expect(suggestLinks([label, word]).filter(s => s.reason === 'phrase')).toEqual([])
    expect(suggestLinks([label, word], [{ path: '/seasonal', keyphrases: ['seasonal scent'] }])[0]).toMatchObject({ to: '/seasonal', phrase: 'seasonal scent' })
  })
  it('ignores a phrase that is everywhere on the site', () => {
    const everywhere = Array.from({ length: 12 }, (_, i) => page(`/p${i}`, `<p>Read our vanilla perfume guide before you buy a new bottle today.</p>${filler}`, { title: `Topic number ${i}` }))
    expect(suggestLinks([guide, ...everywhere]).filter(s => s.reason === 'phrase')).toEqual([])
  })
  it('handles 400 pages in reasonable time', () => {
    const many = Array.from({ length: 400 }, (_, i) => page(`/p${i}`, `<p>${Array.from({ length: 120 }, (_x, j) => `term${(i * 7 + j * 13) % 900}`).join(' ')}</p>`, { title: `Title number ${i}` }))
    const started = performance.now()
    suggestLinks(many)
    expect(performance.now() - started).toBeLessThan(5000)
  })
})

describe('competing pages', () => {
  it('finds a shared main keyphrase in any word order or form', () => {
    const found = findCannibalization([page('/a', ''), page('/b', ''), page('/c', '')], [{ path: '/a', keyphrases: ['vanilla perfumes'] }, { path: '/b/', keyphrases: ['Perfume vanilla'] }, { path: '/c', keyphrases: ['oud'] }])
    expect(found.map(f => f.code)).toEqual(['content-same-keyphrase'])
  })
  it('does not compare across languages', () => {
    expect(findCannibalization([page('/a', ''), page('/hi/a', '', { lang: 'hi' })], [{ path: '/a', keyphrases: ['oud'] }, { path: '/hi/a', keyphrases: ['oud'] }])).toEqual([])
  })
  it('notices near-identical titles', () => {
    expect(findCannibalization([page('/a', '', { title: 'Best Vanilla Perfumes Winter | Site' }), page('/b', '', { title: 'Best Winter Vanilla Perfume Guide | Site' })]).map(f => f.code)).toEqual(['content-similar-titles'])
  })
})
