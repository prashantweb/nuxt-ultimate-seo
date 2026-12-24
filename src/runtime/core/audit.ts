import type { Finding, PageRecord } from './types'
import { canonicalPath, stripSlash } from './url'

export interface AuditInput {
  site: string
  pages: PageRecord[]
  /** Paths listed in the sitemap. Leave out when there is no sitemap. */
  sitemap?: string[]
  /** True when `pages` holds every public page, so a missing one is really missing. */
  complete?: boolean
}

/** Reads directives exactly, so `max-image-preview:none` is not taken for `none`. */
export function hasNoindex(value: string): boolean {
  let agent = ''
  for (const part of value.toLowerCase().split(',')) {
    let directive = part.trim()
    // X-Robots-Tag may name a crawler: "otherbot: noindex, nofollow".
    const colon = directive.indexOf(':')
    const name = directive.slice(0, colon).trim()
    if (colon > 0 && !name.startsWith('max-') && name !== 'unavailable_after') {
      agent = name
      directive = directive.slice(colon + 1).trim()
    }
    if ((directive === 'noindex' || directive === 'none') && (!agent || agent === 'googlebot'))
      return true
  }
  return false
}

const isNoindex = (page: PageRecord) => page.robots.some(hasNoindex)
// "Canonical to 404" or "How to fix a 404" are ordinary titles, so the words must lead.
const NOT_FOUND = /^\W*(?:(?:error|http|status)\W*)*404\b|^\W*(?:(?:page|article|post|product|content)\W+)?not found\b|\bpage not found\b|\bpage (?:doesn.t|does not) exist\b/i

/** Checks that decide whether pages can be indexed, plus basic metadata. */
export function auditPages({ site, pages, sitemap, complete = false }: AuditInput): Finding[] {
  const findings: Finding[] = []
  const add = (severity: Finding['severity'], code: string, target: string, message: string, fix?: string, evidence: Finding['evidence'] = 'google-documented') =>
    findings.push({ severity, code, target, message, fix, evidence })
  const origin = new URL(site).origin
  const byPath = new Map(pages.map(p => [p.path, p]))
  const lookup = (path: string) => byPath.get(path) ?? byPath.get(stripSlash(path)) ?? byPath.get(`${path}/`)

  for (const raw of sitemap ?? []) {
    const path = canonicalPath(raw)
    const page = lookup(path)
    if (!page) {
      if (complete)
        add('error', 'sitemap-missing-page', path, `${path} is in the sitemap but was not built.`, 'Remove it from the sitemap.')
      continue
    }
    if (page.redirectedTo)
      add('warn', 'sitemap-redirect', path, `${path} is in the sitemap but redirects to ${page.redirectedTo}.`, 'List the final address.')
    else if (page.status !== 200)
      add('error', 'sitemap-bad-status', path, `${path} is in the sitemap but returns ${page.status}.`, 'Fix the page or remove it from the sitemap.')
    else if (isNoindex(page))
      add('error', 'sitemap-noindex', path, `${path} is in the sitemap but marked noindex.`, 'Remove one of the two.')
  }

  const titles = new Map<string, string[]>()
  const descriptions = new Map<string, string[]>()
  const inbound = new Set<string>()
  for (const page of pages) {
    for (const link of page.links) {
      if (stripSlash(link) !== stripSlash(page.path))
        inbound.add(stripSlash(link))
    }
    if (page.status !== 200 || page.redirectedTo)
      continue
    const { path } = page

    for (const block of page.jsonLd) {
      if (!block.valid)
        add('error', 'jsonld-invalid', path, `${path} has structured data that is not valid JSON: ${block.error}.`)
    }
    if (isNoindex(page))
      continue

    if (NOT_FOUND.test(page.title))
      add('warn', 'soft-404', path, `${path} returns 200, but its title says "${page.title}".`, 'Return status 404 or 410 for missing pages.')

    const canonicals = [...new Set(page.canonicals)]
    if (canonicals.length > 1) {
      add('error', 'canonical-multiple', path, `${path} names ${canonicals.length} different canonical addresses.`, 'Keep one.')
    }
    else if (!canonicals.length) {
      add('warn', 'canonical-missing', path, `${path} has no canonical address.`)
    }
    else {
      let url: URL | undefined
      try {
        url = new URL(canonicals[0]!, `${origin}${path}`)
      }
      catch {
        add('error', 'canonical-invalid', path, `${path} has a canonical address that is not a URL: ${canonicals[0]}.`)
      }
      if (url && url.origin !== origin) {
        add('warn', 'canonical-other-site', path, `${path} gives credit to another address: ${url.origin}.`, 'Check that this is intended.')
      }
      else if (url) {
        const target = canonicalPath(url.pathname)
        const page2 = lookup(target)
        if (page2 && page2 !== page) {
          if (page2.status !== 200 || page2.redirectedTo)
            add('error', 'canonical-broken', path, `${path} has a canonical address that ${page2.redirectedTo ? 'redirects' : `returns ${page2.status}`}: ${target}.`)
          else if (isNoindex(page2))
            add('error', 'canonical-noindex', path, `${path} has a canonical address marked noindex: ${target}.`)
          else if (sitemap?.some(s => canonicalPath(s) === path))
            add('warn', 'sitemap-not-canonical', path, `${path} is in the sitemap, but its canonical address is ${target}.`)
        }
        else if (!page2 && complete) {
          add('error', 'canonical-broken', path, `${path} has a canonical address that does not exist: ${target}.`)
        }
        if (url.search)
          add('warn', 'canonical-query', path, `${path} has a query string in its canonical address.`)
      }
    }

    if (!page.title)
      add('error', 'title-missing', path, `${path} has no title.`)
    else
      titles.set(page.title, [...titles.get(page.title) ?? [], path])
    if (!page.description)
      add('warn', 'description-missing', path, `${path} has no description.`)
    else
      descriptions.set(page.description, [...descriptions.get(page.description) ?? [], path])
    if (page.h1Count !== 1)
      add('info', 'h1-count', path, `${path} has ${page.h1Count} main headings (H1).`, undefined, 'heuristic')

    for (const { lang, href } of page.hreflang) {
      let target: string
      try {
        const url = new URL(href, `${origin}${path}`)
        if (url.origin !== origin)
          continue
        target = canonicalPath(url.pathname)
      }
      catch {
        add('error', 'hreflang-invalid', path, `${path} has an invalid address for language "${lang}".`)
        continue
      }
      const other = lookup(target)
      if (other && other !== page && !other.hreflang.some((h) => {
        try {
          return stripSlash(canonicalPath(new URL(h.href, origin).pathname)) === stripSlash(path)
        }
        catch {
          return false
        }
      }))
        add('warn', 'hreflang-no-return', path, `${path} points to ${target} for "${lang}", but that page does not link back.`)
    }
  }

  for (const [label, map] of [['title', titles], ['description', descriptions]] as const) {
    for (const [value, paths] of map) {
      if (paths.length > 1)
        add('warn', `${label}-duplicate`, value, `${paths.length} pages share the ${label} "${value.slice(0, 60)}": ${paths.slice(0, 5).join(', ')}.`)
    }
  }
  if (complete) {
    for (const page of pages) {
      if (page.status === 200 && !page.redirectedTo && !isNoindex(page) && page.path !== '/' && !inbound.has(stripSlash(page.path)))
        add('warn', 'orphan-page', page.path, `No other page links to ${page.path}.`, 'Link to it from a related page.')
    }
  }
  return findings
}

const ORDER = { error: 0, warn: 1, info: 2 }
export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.code.localeCompare(b.code))
}
