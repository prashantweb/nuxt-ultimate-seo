import type { Finding, PageRecord } from './types'
import { hasNoindex } from './audit'
import { readLimits } from './guidelines'
import { canonicalPath, stripSlash } from './url'

const words = (page: PageRecord) => page.blocks.reduce((sum, b) => sum + b.text.split(/\s+/).filter(Boolean).length, 0)
const canonical = (page: PageRecord) => {
  const value = page.canonicals[0]
  return value && URL.canParse(value, 'https://x.invalid') ? stripSlash(canonicalPath(new URL(value, 'https://x.invalid').pathname)) : ''
}
const types = (page: PageRecord) => [...new Set(page.jsonLd.flatMap(b => b.types))].sort()

/**
 * What a release would change for search, compared with the site that is live
 * now. `moved` says where the new version sends an address it no longer has.
 */
export function compareReleases(live: PageRecord[], next: PageRecord[], moved: Map<string, { status: number, to?: string }> = new Map()): Finding[] {
  const findings: Finding[] = []
  const add = (severity: Finding['severity'], code: string, target: string, message: string, fix?: string) =>
    findings.push({ severity, code, target, message, fix, evidence: 'technical' })
  const open = (list: PageRecord[]) => new Map(list.filter(p => p.status === 200 && !p.redirectedTo).map(p => [stripSlash(p.path), p]))
  const [before, after] = [open(live), open(next)]
  const show = (value: string) => value ? `"${value.slice(0, 80)}"` : 'nothing'

  for (const [path, old] of before) {
    const page = after.get(path)
    if (!page) {
      const answer = moved.get(path)
      if (answer?.status === 200)
        add('info', 'release-unlinked', path, `${path} still opens, but the new version no longer lists or links it.`)
      else if (answer && answer.status >= 300 && answer.status < 400)
        add('info', 'release-moved', path, `${path} now redirects to ${answer.to ?? 'another address'}.`)
      else if (answer?.status === 410)
        add('warn', 'release-removed', path, `${path} is gone on purpose (410).`)
      else
        add('error', 'release-lost', path, `${path} is live now, but the new version ${answer ? `returns ${answer.status}` : 'does not have it'}.`, 'Restore the page, or redirect its address.')
      continue
    }
    if (!old.robots.some(hasNoindex) && page.robots.some(hasNoindex))
      add('error', 'release-noindex', path, `${path} would disappear from search: the new version marks it noindex.`, 'Remove noindex, unless this is intended.')
    if (readLimits(old.robots).snippet !== 0 && readLimits(page.robots).snippet === 0)
      add('error', 'release-snippet', path, `${path} would lose its text in search results and AI answers.`, 'Remove nosnippet or max-snippet:0.')
    if (canonical(old) !== canonical(page))
      add('warn', 'release-canonical', path, `The canonical address of ${path} changes from ${canonical(old) || 'none'} to ${canonical(page) || 'none'}.`)
    if (old.title !== page.title)
      add(page.title ? 'info' : 'error', 'release-title', path, `The title of ${path} changes from ${show(old.title)} to ${show(page.title)}.`)
    if (old.description !== page.description)
      add(page.description ? 'info' : 'warn', 'release-description', path, `The description of ${path} changes from ${show(old.description)} to ${show(page.description)}.`)
    if ((old.facts.h1[0] ?? '') !== (page.facts.h1[0] ?? ''))
      add(page.facts.h1[0] ? 'info' : 'warn', 'release-heading', path, `The main heading of ${path} changes from ${show(old.facts.h1[0] ?? '')} to ${show(page.facts.h1[0] ?? '')}.`)
    const [was, is] = [words(old), words(page)]
    if (was >= 50 && is < was * 0.7)
      add(is < was * 0.3 ? 'error' : 'warn', 'release-text', path, `${path} would lose ${Math.round((1 - is / was) * 100)}% of its text (${was} words now, ${is} after).`, 'Check that the content still loads on the server.')
    const lost = types(old).filter(t => !types(page).includes(t))
    if (lost.length)
      add('warn', 'release-schema', path, `${path} would lose its ${lost.join(', ')} markup.`)
    if (old.meta['og:image'] && !page.meta['og:image'])
      add('warn', 'release-image', path, `${path} would lose its sharing image.`)
  }
  const added = [...after.keys()].filter(p => !before.has(p))
  if (added.length)
    add('info', 'release-new', added[0]!, `${added.length} new page(s): ${added.slice(0, 5).join(', ')}${added.length > 5 ? ' and more' : ''}.`)
  return findings
}
