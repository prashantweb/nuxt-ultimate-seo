import type { Finding, PageRecord } from './types'
import { isStop, stems, words } from './language'
import { stripSlash } from './url'

export interface PageHints {
  path: string
  keyphrases?: string[]
  cornerstone?: boolean
}

export interface LinkNode {
  path: string
  title: string
  /** Clicks from the home page. Undefined when it cannot be reached. */
  depth?: number
  /** Pages that link here from their text, and from anywhere at all. */
  fromContent: number
  fromAnywhere: number
  outgoing: number
  anchors: Record<string, number>
}

export interface LinkSuggestion {
  from: string
  to: string
  score: number
  /** Words on the page that could carry the link. */
  phrase?: string
  reason: 'phrase' | 'topic'
}

/** Link texts that say nothing about the page behind them. */
export const GENERIC_TEXT = new Set(['click here', 'here', 'read more', 'more', 'learn more', 'this', 'link', 'this page', 'this article', 'continue reading', 'see more', 'find out more', 'website', 'page', 'go', 'details', 'click', 'see here'])
const live = (page: PageRecord) => page.status === 200 && !page.redirectedTo && !page.robots.some(r => /\bnoindex\b/.test(r))

export function buildLinkGraph(pages: PageRecord[]): Map<string, LinkNode> {
  const graph = new Map<string, LinkNode>()
  const usable = pages.filter(p => p.status === 200 && !p.redirectedTo)
  for (const page of usable)
    graph.set(stripSlash(page.path), { path: stripSlash(page.path), title: page.title, fromContent: 0, fromAnywhere: 0, outgoing: 0, anchors: {} })

  const next = new Map<string, Set<string>>()
  for (const page of usable) {
    const from = stripSlash(page.path)
    const seen = new Set<string>()
    const seenContent = new Set<string>()
    for (const link of page.anchors) {
      const to = stripSlash(link.path)
      const node = graph.get(to)
      if (!node || to === from)
        continue
      if (link.text) {
        const text = link.text.toLowerCase().slice(0, 100)
        if (link.content)
          node.anchors[text] = (node.anchors[text] ?? 0) + 1
      }
      if (!link.nofollow)
        seen.add(to)
      if (link.content && !link.nofollow)
        seenContent.add(to)
    }
    seen.forEach(to => graph.get(to)!.fromAnywhere++)
    seenContent.forEach(to => graph.get(to)!.fromContent++)
    graph.get(from)!.outgoing = seenContent.size
    next.set(from, seen)
  }

  let level = graph.has('/') ? ['/'] : []
  for (let depth = 0; level.length; depth++) {
    const following: string[] = []
    for (const path of level) {
      const node = graph.get(path)!
      if (node.depth !== undefined)
        continue
      node.depth = depth
      following.push(...next.get(path) ?? [])
    }
    level = following.filter(p => graph.get(p)!.depth === undefined)
  }
  return graph
}

/** Link advice. Only orphan pages come from Google's documentation; the rest is opinion. */
export function checkLinks(pages: PageRecord[], hints: PageHints[] = [], graph = buildLinkGraph(pages)): Finding[] {
  const findings: Finding[] = []
  const add = (severity: Finding['severity'], code: string, target: string, message: string, fix?: string) =>
    findings.push({ severity, code, target, message, fix, evidence: 'heuristic' })
  const indexable = new Set(pages.filter(live).map(p => stripSlash(p.path)))
  const nodes = [...graph.values()].filter(n => indexable.has(n.path) && n.path !== '/')

  for (const node of nodes) {
    if (!node.fromAnywhere)
      add('warn', 'links-orphan', node.path, `No other page links to ${node.path}.`, 'Link to it from a related page.')
    else if (!node.fromContent)
      add('info', 'links-menu-only', node.path, `${node.path} is linked from menus or footers only.`, 'Link to it from the text of a related page.')
    if (node.depth !== undefined && node.depth > 3)
      add('info', 'links-deep', node.path, `${node.path} is ${node.depth} clicks from the home page.`)
    const texts = Object.entries(node.anchors)
    const total = texts.reduce((sum, [, n]) => sum + n, 0)
    const generic = texts.filter(([text]) => GENERIC_TEXT.has(text.replace(/[^\p{L}\p{N} ]/gu, '').trim())).reduce((sum, [, n]) => sum + n, 0)
    if (generic && generic === total)
      add('info', 'links-generic-text', node.path, `Every text link to ${node.path} says something like "${texts[0]![0]}".`, 'Use words that describe the page.')
  }
  const counts = nodes.map(n => n.fromContent).sort((a, b) => a - b)
  const median = counts[Math.floor(counts.length / 2)] ?? 0
  for (const hint of hints) {
    const node = hint.cornerstone ? graph.get(stripSlash(hint.path)) : undefined
    if (node && node.fromContent <= median && counts.length > 2)
      add('warn', 'links-cornerstone', node.path, `${node.path} is marked as a cornerstone page, but only ${node.fromContent} page(s) link to it from their text. The typical page has ${median}.`)
  }
  for (const page of pages.filter(live)) {
    const blocked = page.anchors.filter(a => a.nofollow && a.content && graph.has(stripSlash(a.path)))
    if (blocked.length)
      add('info', 'links-nofollow', page.path, `${page.path} uses nofollow on ${blocked.length} link(s) to your own pages.`)
  }
  return findings
}

/** A page needs this much running text before it is worth adding a link to it. */
const MIN_SOURCE_WORDS = 100
/** Shorter blocks are labels, buttons and card titles, not sentences. */
const MIN_SENTENCE_WORDS = 8

/** Suggests links between related pages that do not link to each other yet. */
export function suggestLinks(pages: PageRecord[], hints: PageHints[] = [], { perPage = 3, minimum = 0.12 } = {}): LinkSuggestion[] {
  const byPath = new Map(hints.map(h => [stripSlash(h.path), h]))
  const docs = pages.filter(p => live(p) && p.blocks.length && p.path !== '/').map((page) => {
    const path = stripSlash(page.path)
    const body = page.blocks.filter(b => !/^h[1-6]$/.test(b.tag)).map(b => b.text).join('\n')
    const tokens = stems(body, page.lang)
    const counts = new Map<string, number>()
    for (const token of [...tokens, ...stems(page.title, page.lang), ...stems(page.title, page.lang)]) {
      if (!isStop(token) && token.length > 2 && !/^\d+$/.test(token))
        counts.set(token, (counts.get(token) ?? 0) + 1)
    }
    const linked = new Set(page.anchors.filter(a => a.content).map(a => stripSlash(a.path)))
    const sentences = page.blocks.filter(b => /^(?:p|li|dd|blockquote|div)$/.test(b.tag) && words(b.text, page.lang).length >= MIN_SENTENCE_WORDS)
    const prose = sentences.map(b => ` ${stems(b.text, page.lang).join(' ')} `)
    const enough = sentences.reduce((sum, b) => sum + words(b.text, page.lang).length, 0) >= MIN_SOURCE_WORDS
    return { page, path, prose, enough, counts, linked, hint: byPath.get(path) }
  })
  const frequency = new Map<string, number>()
  for (const doc of docs)
    doc.counts.forEach((_, term) => frequency.set(term, (frequency.get(term) ?? 0) + 1))
  const vectors = docs.map(({ counts }) => {
    const weights = new Map<string, number>()
    let length = 0
    counts.forEach((count, term) => {
      const weight = (1 + Math.log(count)) * Math.log(1 + docs.length / frequency.get(term)!)
      weights.set(term, weight)
      length += weight * weight
    })
    return { weights, length: Math.sqrt(length) || 1 }
  })

  const wanted = docs.map(({ page, hint }) => (hint?.keyphrases?.length ? hint.keyphrases : [page.title.split(/\s[|–—-]\s/)[0]!])
    .map((phrase) => {
      const key = stems(phrase, page.lang)
      return { phrase, key: key.join(' '), length: key.length, size: key.filter(w => !isStop(w)).length }
    })
    // One plain word is only trusted when the editor chose it as a keyphrase.
    .filter(p => p.size >= (hint?.keyphrases?.length ? 1 : 2)))
  // Read every page once and note which phrases it holds, instead of searching
  // every page for every phrase.
  const holders = new Map<string, Set<number>>(wanted.flat().map(p => [p.key, new Set()]))
  const lengths = [...new Set(wanted.flat().map(p => p.length))]
  docs.forEach(({ prose }, i) => {
    for (const text of prose) {
      const tokens = text.trim().split(' ')
      for (const length of lengths) {
        for (let at = 0; at + length <= tokens.length; at++)
          holders.get(tokens.slice(at, at + length).join(' '))?.add(i)
      }
    }
  })
  // Words found on many pages are the site's own vocabulary and point nowhere.
  const targets = wanted.map(list => list.filter(p => holders.get(p.key)!.size <= Math.max(3, docs.length / 4)))

  const postings = new Map<string, { at: number[], weight: number[] }>()
  vectors.forEach(({ weights }, i) => weights.forEach((weight, term) => {
    const list = postings.get(term) ?? { at: [], weight: [] }
    list.at.push(i)
    list.weight.push(weight)
    postings.set(term, list)
  }))
  const better = (a: LinkSuggestion, b: LinkSuggestion) => b.score - a.score || (a.to < b.to ? -1 : 1)
  const dots = new Float64Array(docs.length)
  const out: LinkSuggestion[] = []
  docs.forEach((source, i) => {
    if (!source.enough)
      return
    dots.fill(0)
    vectors[i]!.weights.forEach((weight, term) => {
      const { at, weight: other } = postings.get(term)!
      for (let k = 0; k < at.length; k++)
        dots[at[k]!]! += weight * other[k]!
    })
    const best: LinkSuggestion[] = []
    docs.forEach((target, j) => {
      if (i === j)
        return
      const phrase = source.page.lang === target.page.lang ? targets[j]!.find(p => holders.get(p.key)!.has(i))?.phrase : undefined
      const similar = dots[j]! / (vectors[i]!.length * vectors[j]!.length)
      if ((!phrase && similar < minimum) || source.linked.has(target.path))
        return
      const score = Math.round(Math.min(1, similar + (phrase ? 0.4 : 0) + (target.hint?.cornerstone ? 0.05 : 0)) * 100) / 100
      const last = best[perPage - 1]
      if (last && (score < last.score || (score === last.score && target.path > last.to)))
        return
      best.push({ from: source.path, to: target.path, score, reason: phrase ? 'phrase' : 'topic', ...(phrase ? { phrase } : {}) })
      best.sort(better)
      best.length = Math.min(best.length, perPage)
    })
    out.push(...best)
  })
  return out.sort((a, b) => b.score - a.score || (a.from < b.from ? -1 : 1))
}
