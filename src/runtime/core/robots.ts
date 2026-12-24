import type { Finding } from './types'

interface Rule { allow: boolean, path: string }
interface Group { agents: string[], rules: Rule[] }

/** Parses robots.txt the way RFC 9309 and Google describe. */
export function parseRobots(text: string): { groups: Group[], sitemaps: string[] } {
  const groups: Group[] = []
  const sitemaps: string[] = []
  let current: Group | undefined
  let open = false
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const line = raw.split('#', 1)[0]!.trim()
    const at = line.indexOf(':')
    if (at < 0)
      continue
    const key = line.slice(0, at).trim().toLowerCase()
    const value = line.slice(at + 1).trim()
    if (key === 'user-agent') {
      if (!open) {
        current = { agents: [], rules: [] }
        groups.push(current)
        open = true
      }
      current!.agents.push(value.toLowerCase())
    }
    else if (key === 'allow' || key === 'disallow') {
      open = false
      if (current && value)
        current.rules.push({ allow: key === 'allow', path: value })
    }
    else if (key === 'sitemap' && value) {
      sitemaps.push(value)
    }
  }
  return { groups, sitemaps }
}

function matchLength(pattern: string, path: string): number {
  const anchored = pattern.endsWith('$')
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split('*')
  if (!path.startsWith(parts[0]!))
    return -1
  let at = parts[0]!.length
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i]!
    if (anchored && i === parts.length - 1) {
      return path.length - part.length >= at && path.endsWith(part) ? pattern.length : -1
    }
    const found = path.indexOf(part, at)
    if (found < 0)
      return -1
    at = found + part.length
  }
  return !anchored || at === path.length ? pattern.length : -1
}

/** Rules for one crawler: its own groups merged, otherwise the `*` groups. */
export function isAllowed(robots: ReturnType<typeof parseRobots>, agent: string, path: string): { allowed: boolean, rule?: string } {
  const name = agent.toLowerCase()
  const own = robots.groups.filter(g => g.agents.includes(name))
  const rules = (own.length ? own : robots.groups.filter(g => g.agents.includes('*'))).flatMap(g => g.rules)
  let best: Rule | undefined
  let length = -1
  for (const rule of rules) {
    const score = matchLength(rule.path, path)
    if (score > length || (score === length && score >= 0 && rule.allow)) {
      best = rule
      length = score
    }
  }
  return { allowed: best?.allow ?? true, rule: best && `${best.allow ? 'Allow' : 'Disallow'}: ${best.path}` }
}

export const CRAWLERS = {
  search: ['Googlebot', 'Bingbot'],
  aiSearch: ['OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot'],
  aiTraining: ['GPTBot', 'ClaudeBot', 'CCBot', 'Google-Extended', 'Bytespider'],
} as const

/** Fails when Googlebot cannot reach the pages or the files needed to render them. */
export function guardCrawlers(text: string, paths: string[], assets: string[] = ['/_nuxt/entry.js']): Finding[] {
  const robots = parseRobots(text)
  const findings: Finding[] = []
  const report = (agent: string, severity: Finding['severity'], list: string[], what: string) => {
    const blocked = list.map(p => [p, isAllowed(robots, agent, p)] as const).filter(([, r]) => !r.allowed)
    if (!blocked.length)
      return
    const [path, { rule }] = blocked[0]!
    findings.push({
      code: `${agent.toLowerCase()}-blocked`,
      severity,
      evidence: agent === 'Pinterestbot' ? 'pinterest-documented' : 'google-documented',
      target: path,
      message: `robots.txt stops ${agent} from reading ${blocked.length} ${what}, for example ${path} ("${rule}").`,
      fix: `Remove that rule, or add a "User-agent: ${agent}" group that allows these paths.`,
    })
  }
  report('Googlebot', 'error', paths, 'page(s) meant for search')
  report('Googlebot', 'error', assets, 'script or style file(s) needed to render pages')
  report('Bingbot', 'warn', paths, 'page(s) meant for search')
  report('Pinterestbot', 'warn', paths, 'page(s)')
  for (const agent of CRAWLERS.aiSearch)
    report(agent, 'info', paths, 'page(s)')
  return findings
}
