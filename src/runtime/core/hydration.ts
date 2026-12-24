import type { Finding, PageRecord } from './types'
import { hasNoindex } from './audit'

const words = (page: PageRecord) => new Set((page.blocks.map(b => b.text).join(' ').toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) ?? []))
const heading = (page: PageRecord) => page.blocks.filter(b => b.tag === 'h1').map(b => b.text).join(' | ')
const noindex = (page: PageRecord) => page.robots.some(hasNoindex)

/** Structured data as plain text, without values that change on every visit. */
function facts(page: PageRecord): string {
  const clean = (value: unknown): unknown => {
    if (Array.isArray(value))
      return value.map(clean)
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => [k, clean(v)]))
    return value
  }
  return page.jsonLd.map(b => JSON.stringify(clean(b.data ?? b.error))).sort().join('\n')
}

/**
 * Compares what the server sends with what a browser shows. `again` is a second
 * copy from the server: whatever differs between the two changes on every visit.
 */
export function compareRendered(server: PageRecord, browser: PageRecord, again: PageRecord = server): Finding[] {
  const { path } = server
  const findings: Finding[] = []
  const add = (severity: Finding['severity'], code: string, message: string, fix?: string, evidence: Finding['evidence'] = 'google-documented') =>
    findings.push({ severity, code, target: path, message, fix, evidence })
  const changed = (read: (page: PageRecord) => string) => read(server) === read(again) && read(server) !== read(browser)

  if (changed(p => p.canonicals.join(' ')))
    add('error', 'rendered-canonical', `JavaScript changes the canonical address of ${path} from ${server.canonicals.join(', ') || 'none'} to ${browser.canonicals.join(', ') || 'none'}.`, 'Send the same address from the server.')
  if (noindex(server) !== noindex(browser) && noindex(server) === noindex(again))
    add('error', 'rendered-robots', noindex(browser) ? `JavaScript adds noindex to ${path}.` : `The server marks ${path} noindex and JavaScript takes it away. Google may never see the change.`)
  if (changed(p => p.title))
    add('warn', 'rendered-title', `JavaScript changes the title of ${path} from "${server.title}" to "${browser.title}".`)
  if (changed(heading))
    add('warn', 'rendered-heading', `JavaScript changes the main heading of ${path} from "${heading(server) || 'none'}" to "${heading(browser) || 'none'}".`)
  if (changed(facts))
    add('warn', 'rendered-schema', `JavaScript changes the structured data of ${path}.`, 'Send complete structured data from the server.')

  const sent = words(server)
  const shown = words(browser)
  const late = [...shown].filter(w => !sent.has(w)).length
  const lost = [...sent].filter(w => !shown.has(w)).length
  if (shown.size >= 20 && late / shown.size > 0.25)
    add('warn', 'rendered-text-late', `About ${Math.round(late / shown.size * 100)}% of the words on ${path} appear only after JavaScript runs.`, 'Load that content on the server. Many AI crawlers do not run JavaScript.', 'technical')
  if (sent.size >= 20 && lost / sent.size > 0.25)
    add('warn', 'rendered-text-lost', `About ${Math.round(lost / sent.size * 100)}% of the words the server sends for ${path} disappear when JavaScript runs.`, 'Look for an error in the browser console.', 'technical')
  const links = browser.links.filter(l => !server.links.includes(l))
  if (links.length)
    add(links.length > 5 ? 'warn' : 'info', 'rendered-links', `${links.length} link(s) on ${path} exist only after JavaScript runs, for example ${links[0]}.`, undefined, 'technical')
  return findings
}
