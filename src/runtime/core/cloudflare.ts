import type { RedirectRule } from './types'
import { canonicalPath, isAbsolute, splitPath, withBasePath } from './url'

/** Limits from the Cloudflare docs, checked 2026-12-23. */
export const CF_LIMITS = { static: 2000, dynamic: 100, line: 1000 } as const

export interface CloudflareOutput {
  text: string
  static: number
  dynamic: number
  /** Rules Cloudflare cannot express or that exceed its limits. The server handles these. */
  leftover: RedirectRule[]
}

/** Writes the rules Cloudflare can run before the Worker starts. */
export function toCloudflareRedirects(rules: RedirectRule[], base = '/'): CloudflareOutput {
  const fixed: string[] = []
  const dynamic: string[] = []
  const leftover: RedirectRule[] = []

  const ordered = [...rules].sort((a, b) =>
    b.from.length - a.from.length || Number(a.match !== 'exact') - Number(b.match !== 'exact'))
  for (const rule of ordered) {
    // Cloudflare runs all of its rules before ours. A rule may only move there
    // when no rule that stays behind should have beaten it.
    const shadowed = rule.match === 'prefix' && rules.some(other =>
      other !== rule && `${other.from}/`.startsWith(`${rule.from}/`) && other.match !== 'regex' && leftover.includes(other))
    // Our server skips a redirect to the same page; Cloudflare would loop.
    const insideItself = rule.match === 'prefix' && `${splitPath(rule.to ?? '').path}/`.startsWith(`${rule.from}/`)
    const splatInQuery = rule.keepRest && /[?#]/.test(rule.to ?? '')
    if (!rule.to || insideItself || splatInQuery || rule.match === 'regex' || rule.query === 'drop' || shadowed || /[\s:*]/.test(rule.from)) {
      leftover.push(rule)
      continue
    }
    const from = withBasePath(rule.from, base)
    const target = isAbsolute(rule.to) ? rule.to : withBasePath(encodeTarget(rule.to), base)
    const lines = rule.match === 'exact'
      ? [[from, target], [`${from}/`, target]]
      : [[from, target], [`${from}/*`, rule.keepRest ? `${target.replace(/\/$/, '')}/:splat` : target]]
    const text = lines.map(([a, b]) => `${a} ${b} ${rule.status}`)
    const wantStatic = rule.match === 'exact' ? 2 : 1
    const wantDynamic = rule.match === 'exact' ? 0 : 1
    if (rule.from === '/' || text.some(l => l.length > CF_LIMITS.line) || fixed.length + wantStatic > CF_LIMITS.static || dynamic.length + wantDynamic > CF_LIMITS.dynamic) {
      leftover.push(rule)
      continue
    }
    if (rule.match === 'exact') {
      fixed.push(...text)
    }
    else {
      fixed.push(text[0]!)
      dynamic.push(text[1]!)
    }
  }
  return {
    text: [...fixed, ...dynamic].join('\n') + (fixed.length ? '\n' : ''),
    static: fixed.length,
    dynamic: dynamic.length,
    leftover,
  }
}

function encodeTarget(to: string): string {
  const { path } = splitPath(to)
  return canonicalPath(path) + to.slice(path.length).replace(/\s/g, '%20')
}
