import type { Finding, RedirectRuleInput } from './types'
import { compileRedirects } from './redirects'
import { isAbsolute } from './url'

/** Hosts a rule set sends visitors to, for lists that another module has already accepted. */
export const hostsOf = (rules: RedirectRuleInput[]) => rules.flatMap(r => r.to && isAbsolute(r.to) && URL.canParse(r.to) ? [new URL(r.to).host] : [])

/** Finds rules that clash with a second redirect list, such as `seo.redirects` of Nuxt SEO. */
export function compareRedirectOwners(ours: RedirectRuleInput[], theirs: RedirectRuleInput[], allowedHosts: string[] = []): Finding[] {
  if (!ours.length || !theirs.length)
    return []
  const options = { allowedHosts: [...allowedHosts, ...hostsOf(theirs)] }
  const key = (f: Finding) => `${f.code} ${f.target}`
  const alone = new Set([...compileRedirects(ours, options).findings, ...compileRedirects(theirs, options).findings].map(key))
  const findings: Finding[] = []
  for (const f of compileRedirects([...ours, ...theirs], options).findings.filter(f => !alone.has(key(f)))) {
    if (f.code === 'redirect-conflict')
      findings.push({ ...f, code: 'redirect-two-owners', message: `${f.target} is in ultimateSeo.redirects and in seo.redirects, with different results.`, fix: 'Keep it in one list.' })
    else if (f.code === 'redirect-duplicate')
      findings.push({ ...f, code: 'redirect-two-owners', message: `${f.target} is in ultimateSeo.redirects and in seo.redirects.`, fix: 'Keep it in one list.' })
    else if (f.code === 'redirect-loop')
      findings.push({ ...f, code: 'redirect-two-owners', message: `${f.target} never ends, because ultimateSeo.redirects and seo.redirects send visitors back and forth.`, fix: 'Remove one of the two rules.' })
  }
  return findings
}
