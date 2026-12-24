import { canonicalPath } from './url'

/** Addresses that only scanners ask for. Logging them would bury real broken links. */
const PROBE = /\.(?:php\d?|aspx?|jsp|cgi|env|git|sql|bak|ini|ya?ml|zip|tar|gz|rar|7z|log|DS_Store)(?:$|\/|\.)|\/(?:wp-(?:admin|login|content|includes|json|config)|xmlrpc|cgi-bin|phpmyadmin|\.(?:env|git|aws|ssh|svn|vscode)|vendor\/|actuator|owa\/|autodiscover)/i

export interface NotFoundEntry {
  path: string
  count: number
  first: number
  last: number
  /** Host of the page that linked here. The full address is not kept. */
  referrer?: string
}

export interface NotFoundLogOptions {
  maxEntries?: number
  /** Share of hits to record, 0 to 1. Counts are scaled up to match. */
  sampleRate?: number
  random?: () => number
}

/** A fixed-size log. When full, it drops the entry seen longest ago. */
export function createNotFoundLog({ maxEntries = 500, sampleRate = 1, random = Math.random }: NotFoundLogOptions = {}) {
  const entries = new Map<string, NotFoundEntry>()
  return {
    record(rawPath: string, referrer: string | undefined, now: number): boolean {
      const path = canonicalPath(rawPath).slice(0, 300)
      if (PROBE.test(path) || (sampleRate < 1 && random() >= sampleRate))
        return false
      const weight = Math.max(1, Math.round(1 / sampleRate))
      const entry = entries.get(path) ?? { path, count: 0, first: now, last: now }
      entry.count += weight
      entry.last = now
      try {
        if (referrer)
          entry.referrer = new URL(referrer).host
      }
      catch {
        // A malformed referrer is not worth keeping.
      }
      entries.delete(path)
      entries.set(path, entry)
      if (entries.size > maxEntries)
        entries.delete(entries.keys().next().value!)
      return true
    },
    list: () => [...entries.values()],
  }
}

/** Combines the logs written by separate server instances. */
export function mergeNotFound(logs: NotFoundEntry[][]): NotFoundEntry[] {
  const merged = new Map<string, NotFoundEntry>()
  for (const entry of logs.flat()) {
    const found = merged.get(entry.path)
    if (!found) {
      merged.set(entry.path, { ...entry })
      continue
    }
    found.count += entry.count
    found.first = Math.min(found.first, entry.first)
    if (entry.last >= found.last) {
      found.last = entry.last
      found.referrer = entry.referrer ?? found.referrer
    }
  }
  return [...merged.values()].sort((a, b) => b.count - a.count || b.last - a.last)
}
