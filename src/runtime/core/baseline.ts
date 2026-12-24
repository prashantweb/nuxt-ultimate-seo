import type { Finding } from './types'

export interface Baseline {
  version: 1
  /** Release of this package that wrote the file. */
  tool: string
  findings: { code: string, target: string, detail: string }[]
}

/** These mean the check itself did not finish, so no baseline may excuse them. */
export const UNFINISHED = new Set(['start-unavailable', 'page-unreachable', 'sitemap-unavailable', 'robots-unavailable', 'pages-unread'])

/** The wording without its numbers, so "3 pages" becoming "4 pages" is not a new problem. */
const detail = (f: Finding) => f.message.replace(/\d+/g, '#')
const loose = (f: { code: string, target?: string }) => `${f.code}\u0000${f.target ?? ''}`
const exact = (f: { code: string, target?: string, detail: string }) => `${loose(f)}\u0000${f.detail}`

export function createBaseline(findings: Finding[], tool: string): Baseline {
  const unique = new Map(findings.filter(f => f.severity !== 'info' && !UNFINISHED.has(f.code)).map((f) => {
    const entry = { code: f.code, target: f.target ?? '', detail: detail(f) }
    return [exact(entry), entry]
  }))
  return { version: 1, tool, findings: [...unique].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, entry]) => entry) }
}

/** Splits findings into new and known, and lists what has been fixed. */
export function compareBaseline(findings: Finding[], baseline: Baseline | undefined, tool: string): { fresh: Finding[], known: Finding[], fixed: Baseline['findings'] } {
  const saved = baseline?.findings ?? []
  // Another release may word things differently, so match on code and page only.
  const same = baseline?.tool === tool
  const keys = new Set(saved.map(s => same ? exact(s) : loose(s)))
  const key = (f: Finding) => same ? exact({ ...f, detail: detail(f) }) : loose(f)
  const fresh: Finding[] = []
  const known: Finding[] = []
  for (const finding of findings)
    (keys.has(key(finding)) && !UNFINISHED.has(finding.code) ? known : fresh).push(finding)
  const now = new Set(findings.map(key))
  return { fresh, known, fixed: saved.filter(s => !now.has(same ? exact(s) : loose(s))) }
}

/** Notes that GitHub shows next to a failed run. */
export function githubNotes(findings: Finding[]): string {
  const text = (value: string) => value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
  const property = (value: string) => text(value).replace(/:/g, '%3A').replace(/,/g, '%2C')
  return findings.filter(f => f.severity !== 'info').map(f => `::${f.severity === 'error' ? 'error' : 'warning'} title=${property(f.code)}::${text(f.message + (f.fix ? ` ${f.fix}` : ''))}`).join('\n')
}
