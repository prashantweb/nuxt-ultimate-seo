import type { Finding } from '../runtime/core'
import { compareReleases, stripSlash } from '../runtime/core'
import { readAddress } from './address'
import { probeSite } from './probe'

/** Reads both versions as if they were the same site, and compares them page by page. */
export async function compareSites(next: string, live: string, options: { max?: number, fetch?: typeof fetch } = {}): Promise<{ findings: Finding[], before: number, after: number }> {
  const { max = 500, fetch: request = fetch } = options
  const old = await probeSite(live, { max, images: false, fetch: request })
  const fresh = await probeSite(next, { max, images: false, site: old.site, fetch: request })
  for (const [result, address] of [[old, live], [fresh, next]] as const) {
    if (!result.pages.some(p => p.status === 200 && !p.redirectedTo))
      throw new Error(`No page could be read at ${address}, so there is nothing to compare.`)
  }
  const { origin } = readAddress(next)
  const here = new Set(fresh.pages.filter(p => p.status === 200 && !p.redirectedTo).map(p => stripSlash(p.path)))
  const moved = new Map<string, { status: number, to?: string }>()
  for (const page of old.pages.filter(p => p.status === 200 && !p.redirectedTo && !here.has(stripSlash(p.path)))) {
    const response = await request(origin + page.path, { redirect: 'manual', signal: AbortSignal.timeout(20_000) }).catch(() => undefined)
    await response?.body?.cancel()
    if (response)
      moved.set(stripSlash(page.path), { status: response.status, to: response.headers.get('location') ?? undefined })
  }
  return { findings: compareReleases(old.pages, fresh.pages, moved), before: old.pages.length, after: fresh.pages.length }
}
