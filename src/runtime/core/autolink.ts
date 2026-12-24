import { canonicalPath, isAbsolute, splitPath, stripSlash } from './url'

export interface AutoLinkRule {
  /** Words to turn into a link. Several spellings are allowed. */
  phrase: string | string[]
  /** Page on this site. */
  to: string
}

/** Nuxt Content's stored form: text, or [tag, attributes, ...children]. */
export type MiniNode = string | [string, Record<string, unknown>, ...MiniNode[]]

// Links are only added inside these. Everything else, including MDC components,
// headings, code, buttons and existing links, is left exactly as written.
const OPEN_TAGS = new Set(['p', 'li', 'ul', 'ol', 'blockquote', 'em', 'strong', 'del', 'table', 'tbody', 'tr', 'td', 'dl', 'dd', 'div', 'section', 'article', 'span'])

export interface AutoLinker {
  link: (nodes: MiniNode[], path: string) => { nodes: MiniNode[], added: { phrase: string, to: string }[] }
}

export function checkAutoLinkRules(rules: AutoLinkRule[]): string[] {
  const problems: string[] = []
  const seen = new Map<string, string>()
  for (const rule of rules) {
    const phrases = [rule.phrase ?? []].flat()
    const label = JSON.stringify(phrases[0] ?? '')
    if (!phrases.length || phrases.some(p => typeof p !== 'string' || p.trim().length < 3))
      problems.push(`Auto-link rule ${label} needs a phrase of at least 3 characters.`)
    if (typeof rule.to !== 'string' || !rule.to.startsWith('/') || isAbsolute(rule.to) || rule.to.startsWith('/\\'))
      problems.push(`Auto-link rule ${label} must point to a page on this site, starting with one /.`)
    for (const phrase of phrases) {
      const key = String(phrase).trim().toLowerCase()
      if (seen.has(key) && seen.get(key) !== rule.to)
        problems.push(`Auto-link phrase "${phrase}" points to two pages: ${seen.get(key)} and ${rule.to}.`)
      seen.set(key, rule.to)
    }
  }
  return problems
}

export function createAutoLinker(rules: AutoLinkRule[], maxPerPage = 3): AutoLinker {
  const targets = new Map<string, string>()
  for (const rule of rules) {
    for (const phrase of [rule.phrase].flat())
      targets.set(phrase.trim().toLowerCase().replace(/\s+/g, ' '), rule.to)
  }
  // Longest first, so "vanilla perfume" wins over "vanilla".
  const phrases = [...targets.keys()].sort((a, b) => b.length - a.length)
  const escaped = phrases.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'))
  const pattern = phrases.length ? new RegExp(`(?<![\\p{L}\\p{N}\\p{M}_/@.-])(?:${escaped.join('|')})(?![\\p{L}\\p{N}\\p{M}_/@-])`, 'giu') : undefined
  const clean = (url: string) => stripSlash(canonicalPath(splitPath(url).path))

  return {
    link(nodes, path) {
      const added: { phrase: string, to: string }[] = []
      if (!pattern)
        return { nodes, added }
      // Pages already linked, the page itself, and pages linked by this run.
      const done = new Set([clean(path)])
      const scan = (list: MiniNode[]) => list.forEach((node) => {
        if (typeof node === 'string')
          return
        const href = node[0] === 'a' ? node[1]?.href : undefined
        if (typeof href === 'string' && !isAbsolute(href))
          done.add(clean(href))
        scan(node.slice(2) as MiniNode[])
      })
      scan(nodes)

      const text = (value: string): MiniNode[] => {
        const out: MiniNode[] = []
        let from = 0
        for (const match of value.matchAll(pattern)) {
          const to = targets.get(match[0].toLowerCase().replace(/\s+/g, ' '))
          if (!to || added.length >= maxPerPage || done.has(clean(to)))
            continue
          done.add(clean(to))
          added.push({ phrase: match[0], to })
          if (match.index > from)
            out.push(value.slice(from, match.index))
          out.push(['a', { href: to }, match[0]])
          from = match.index + match[0].length
        }
        if (!from)
          return [value]
        if (from < value.length)
          out.push(value.slice(from))
        return out
      }
      const walk = (list: MiniNode[], top: boolean): MiniNode[] => list.flatMap((node): MiniNode[] => {
        if (typeof node === 'string')
          return top ? [node] : text(node)
        return OPEN_TAGS.has(node[0]) ? [[node[0], node[1], ...walk(node.slice(2) as MiniNode[], false)]] : [node]
      })
      return { nodes: walk(nodes, true), added }
    },
  }
}
