import type { MiniNode } from '../../src/runtime/core'
import { describe, expect, it } from 'vitest'
import { checkAutoLinkRules, createAutoLinker } from '../../src/runtime/core'

const rules = [{ phrase: 'vanilla', to: '/vanilla' }, { phrase: ['vanilla perfume', 'vanilla scents'], to: '/guide' }, { phrase: 'oud', to: '/oud' }]
const run = (nodes: MiniNode[], path = '/x', max = 3) => createAutoLinker(rules, max).link(nodes, path)
const p = (...children: MiniNode[]): MiniNode => ['p', {}, ...children]

describe('auto-linker', () => {
  it('links the longest phrase, once per page', () => {
    expect(run([p('A Vanilla perfume and vanilla perfume, with vanilla.')]).nodes).toEqual([p('A ', ['a', { href: '/guide' }, 'Vanilla perfume'], ' and vanilla perfume, with ', ['a', { href: '/vanilla' }, 'vanilla'], '.')])
  })
  it.each(['h1', 'h2', 'a', 'code', 'pre', 'button', 'my-component', 'alert', 'script'])('never touches <%s>', (tag) => {
    const nodes: MiniNode[] = [[tag, {}, 'vanilla', ['p', {}, 'oud']]]
    expect(run(nodes)).toEqual({ nodes, added: [] })
  })
  it('works inside emphasis, lists and tables, but not a link nested in them', () => {
    expect(run([['ul', {}, ['li', {}, ['strong', {}, 'oud']]]]).added).toHaveLength(1)
    expect(run([p(['em', {}, ['a', { href: '/z' }, 'oud']])]).added).toHaveLength(0)
  })
  it('does not link a page to itself or to a page it already links to', () => {
    expect(run([p('oud')], '/oud/').added).toEqual([])
    expect(run([p('oud'), p(['a', { href: '/oud/?x=1#y' }, 'see'])]).added).toEqual([])
  })
  it('matches whole words only, in any script', () => {
    for (const text of ['ouds', 'cloud', 'oud-like', 'my-oud', '/oud/', 'oud@x.com', 'www.oud', 'oudé', 'ओoud'])
      expect(run([p(text)]).added, text).toEqual([])
    for (const text of ['oud', '(oud)', '“Oud”', 'oud.', 'oud’s'])
      expect(run([p(text)]).added, text).toHaveLength(1)
  })
  it('stops at the limit and keeps text order', () => {
    expect(run([p('oud, vanilla perfume, vanilla')], '/x', 2).added.map(a => a.to)).toEqual(['/oud', '/guide'])
  })
  it('does not change its input and gives the same result twice', () => {
    const nodes: MiniNode[] = [p('oud')]
    const before = JSON.stringify(nodes)
    const once = run(nodes).nodes
    expect(JSON.stringify(nodes)).toBe(before)
    expect(run(once).nodes).toEqual(once)
  })
  it('treats special characters in a phrase as plain text', () => {
    expect(createAutoLinker([{ phrase: 'a.b (c)', to: '/z' }]).link([p('axb (c) a.b (c)')], '/x').added).toHaveLength(1)
  })
  it('refuses rules that leave the site, are too short or disagree', () => {
    expect(checkAutoLinkRules(rules)).toEqual([])
    for (const to of ['https://x.com', '//x.com', 'x', '/\\x.com'])
      expect(checkAutoLinkRules([{ phrase: 'abc', to }]), to).toHaveLength(1)
    expect(checkAutoLinkRules([{ phrase: 'ab', to: '/a' }])).toHaveLength(1)
    expect(checkAutoLinkRules([{ phrase: 'abc', to: '/a' }, { phrase: 'ABC', to: '/b' }])).toHaveLength(1)
  })
})
