import type { Finding, PageRecord } from '../runtime/core'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'pathe'
import { auditPages, canonicalPath, checkGuidelines, checkSchema, checkSitemapDates, checkSpeed, guardCrawlers, readPage, readSitemap, stripSlash } from '../runtime/core'
import { isInside, readAddress } from './address'
import { checkImages } from './images'

const IGNORE = new Set(['/200', '/404'])

/** Checks the prerendered pages of a finished build. `site` may hold the path the site lives under. */
export async function auditBuild(dir: string, site: string, affiliates?: string[]): Promise<{ findings: Finding[], pages: PageRecord[] }> {
  if (!existsSync(dir))
    throw new Error(`Build folder not found: ${dir}. Run "nuxt generate" or "nuxt build" first.`)
  const { origin, base } = readAddress(site)
  const files = (await readdir(dir, { recursive: true, withFileTypes: true })).filter(f => f.isFile())
  const pages: PageRecord[] = []
  const listed = new Set<string>()
  let hasSitemap = false
  const dates: Record<string, string> = {}
  let longest = 0
  for (const entry of files) {
    const file = join(entry.parentPath, entry.name)
    const name = `/${relative(dir, file)}`
    if (name.endsWith('.html')) {
      const inner = canonicalPath(name.replace(/(?:\/index)?\.html$/, '') || '/')
      // Some hosts want the files inside a folder named like the path, others do not.
      const path = !base || isInside(inner, base) ? inner : base + (inner === '/' ? '' : inner)
      if (!IGNORE.has(inner.slice(isInside(inner, base) ? base.length : 0)))
        pages.push(readPage(await readFile(file, 'utf8'), { url: origin + path }))
    }
    else if (/sitemap[^/]*\.xml$/.test(name) || name.startsWith('/__sitemap__/') && name.endsWith('.xml')) {
      hasSitemap = true
      const { index, locs, dates: found } = readSitemap(await readFile(file, 'utf8'))
      Object.assign(dates, found)
      longest = Math.max(longest, index ? 0 : locs.length)
      if (!index)
        locs.forEach(l => listed.add(canonicalPath(new URL(l, origin).pathname)))
    }
  }
  pages.sort((a, b) => a.path < b.path ? -1 : 1)
  // Pages rendered on request leave no file, so a gap here proves nothing.
  const complete = existsSync(join(dir, '404.html')) && !existsSync(join(dir, '../server'))
  const findings = auditPages({ site: origin, pages, sitemap: hasSitemap ? [...listed] : undefined, complete })
  findings.push(...checkSitemapDates(dates, longest), ...checkGuidelines(pages, { site: origin, affiliates }))
  const names = new Map(files.map(f => [`/${relative(dir, join(f.parentPath, f.name))}`, join(f.parentPath, f.name)]))
  const fromDisk = (async (input: string | URL) => {
    let path = new URL(input).pathname
    try {
      path = decodeURIComponent(path)
    }
    catch {
      // Not encoded properly; look for it as it stands.
    }
    const file = names.get(path) ?? (base && isInside(path, base) ? names.get(path.slice(base.length)) : undefined)
    return file ? new Response(new Uint8Array(await readFile(file))) : new Response('', { status: 404 })
  }) as typeof fetch
  findings.push(...await checkImages(pages, { origin, site: origin, request: fromDisk, max: 2000, complete }))
  if (complete) {
    // The host answers these itself, so no file is needed.
    const rules = names.has('/_redirects') ? (await readFile(names.get('/_redirects')!, 'utf8')).split('\n').map(l => l.trim().split(/\s+/)[0]!).filter(r => r.startsWith('/')) : []
    const redirected = (path: string) => rules.some(r => /[*:]/.test(r) ? path.startsWith(r.split(/[*:]/)[0]!) : stripSlash(r) === stripSlash(path))
    const here = new Set(pages.map(p => stripSlash(p.path)))
    const lost = new Map<string, string[]>()
    for (const page of pages) {
      for (const link of new Set(page.links)) {
        if (isInside(link, base) && !here.has(stripSlash(link)) && !redirected(link) && (await fromDisk(origin + link)).status === 404)
          lost.set(link, [...lost.get(link) ?? [], page.path])
      }
    }
    for (const [link, from] of lost)
      findings.push({ code: 'link-broken', severity: 'warn', evidence: 'google-documented', target: link, message: `${link} was not built, but it is linked from ${from[0]}${from.length > 1 ? ` and ${from.length - 1} more` : ''}.`, fix: 'Change or remove the link, or redirect the address.' })
  }
  findings.push(...checkSchema(pages, { site: origin }))
  findings.push(...checkSpeed(pages))
  const robots = join(dir, 'robots.txt')
  if (existsSync(robots))
    findings.push(...guardCrawlers(await readFile(robots, 'utf8'), pages.map(p => p.path)))
  return { findings, pages }
}
