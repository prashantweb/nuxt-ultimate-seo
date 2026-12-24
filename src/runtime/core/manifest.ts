import type { Finding, RedirectRuleInput } from './types'
import { canonicalPath, stripSlash } from './url'

export interface ManifestEntry {
  /** Stable identity: the `seoId` front matter value, or the content file id. */
  id: string
  path: string
  title?: string
  /** True when `id` comes from front matter and survives a file rename. */
  stable?: boolean
  /** True when Pins point here. Losing such an address stops the build. */
  pinned?: boolean
}

export interface UrlManifest {
  version: 1
  entries: ManifestEntry[]
  /** Redirects from earlier moves. They stay until the old address is used again. */
  redirects?: RedirectRuleInput[]
}

export interface ManifestDiff {
  /** Safe to apply: the same document moved to a new URL. */
  redirects: RedirectRuleInput[]
  /** Likely moves that a person should confirm. */
  suggestions: RedirectRuleInput[]
  removed: ManifestEntry[]
  findings: Finding[]
}

export function createManifest(entries: ManifestEntry[], redirects: RedirectRuleInput[] = []): UrlManifest {
  const clean = entries.map(e => ({ ...e, path: stripSlash(canonicalPath(e.path)) }))
  clean.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : a.id < b.id ? -1 : 1)
  return { version: 1, entries: clean, ...(redirects.length ? { redirects } : {}) }
}

/** Joins saved and new moves, dropping any whose old address is live again. */
export function mergeMoves(saved: RedirectRuleInput[], moved: RedirectRuleInput[], live: ManifestEntry[]): RedirectRuleInput[] {
  const used = new Set(live.map(e => stripSlash(canonicalPath(e.path))))
  const byFrom = new Map<string, RedirectRuleInput>()
  for (const rule of [...saved, ...moved])
    byFrom.set(stripSlash(canonicalPath(rule.from)), rule)
  return [...byFrom].filter(([from]) => !used.has(from)).map(([, rule]) => rule)
}

/** Compares the URLs of the last deployment with the new build. */
export function diffManifests(previous: UrlManifest | undefined, next: UrlManifest): ManifestDiff {
  const result: ManifestDiff = { redirects: [], suggestions: [], removed: [], findings: [] }
  const add = (f: Omit<Finding, 'evidence'>) => result.findings.push({ ...f, evidence: 'technical' })

  const byPath = new Map<string, ManifestEntry>()
  const byId = new Map<string, ManifestEntry>()
  for (const entry of next.entries) {
    const twin = byPath.get(entry.path)
    if (twin)
      add({ code: 'url-collision', severity: 'error', target: entry.path, message: `Two documents share ${entry.path}: ${twin.id} and ${entry.id}.` })
    else
      byPath.set(entry.path, entry)
    if (byId.has(entry.id))
      add({ code: 'id-collision', severity: 'error', target: entry.id, message: `The id "${entry.id}" is used by ${byId.get(entry.id)!.path} and ${entry.path}.` })
    else
      byId.set(entry.id, entry)
  }
  if (!previous)
    return result

  const oldIds = new Set(previous.entries.map(e => e.id))
  const fresh = next.entries.filter(e => !oldIds.has(e.id))
  for (const old of previous.entries) {
    const now = byId.get(old.id)
    if (now?.path === old.path)
      continue
    if (byPath.has(old.path)) {
      // The old address now shows something else, so a redirect would hide it.
      if (now)
        add({ code: 'url-reused', severity: 'warn', target: old.path, message: `${old.path} moved to ${now.path}, but another document now uses the old address. No redirect was added.` })
      continue
    }
    if (now) {
      result.redirects.push({ from: old.path, to: now.path, status: 301 })
      continue
    }
    const slug = old.path.split('/').pop()
    const matches = fresh.filter(e => (old.title && e.title === old.title) || e.path.split('/').pop() === slug)
    if (matches.length === 1) {
      result.suggestions.push({ from: old.path, to: matches[0]!.path, status: 301 })
      add({ code: 'url-maybe-moved', severity: 'warn', target: old.path, message: `${old.path} is gone and looks like ${matches[0]!.path}.`, fix: 'Confirm it by adding the redirect, or add a fixed seoId to the front matter before renaming files.' })
    }
    else {
      result.removed.push(old)
      add({ code: old.pinned ? 'pinned-url-removed' : 'url-removed', severity: old.pinned ? 'error' : 'warn', target: old.path, message: old.pinned ? `${old.path} is gone and has no redirect, but Pins point to it. Pins keep sending visitors for years.` : `${old.path} is gone and has no redirect.`, fix: 'Add a redirect to the closest page, or status 410 if nothing replaces it.' })
    }
  }
  return result
}
