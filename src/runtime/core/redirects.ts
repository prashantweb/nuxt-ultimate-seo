import type { Finding, RedirectRule, RedirectRuleInput, RedirectStatus } from './types'
import { checkRegex, MAX_REGEX_PATH } from './regex-safety'
import { canonicalPath, isAbsolute, mergeQuery, splitPath, stripSlash } from './url'

const STATUSES = new Set<number>([301, 302, 307, 308, 410, 451])
const MAX_HOPS = 10

export interface RedirectOptions {
  /** Hosts a rule may send visitors to. */
  allowedHosts?: string[]
  /** Paths known to exist, used to spot rules that hide a live page. */
  knownPaths?: Iterable<string>
}

export interface RedirectResult {
  status: RedirectStatus
  location?: string
  rule: RedirectRule
}

export interface Matcher {
  match: (path: string, query?: string) => RedirectResult | undefined
}

const isGone = (status: number) => status === 410 || status === 451

/** Validates and normalizes one rule. Returns a message when it cannot be used. */
export function normalizeRule(input: RedirectRuleInput, options: RedirectOptions = {}): RedirectRule | string {
  if (typeof input?.from !== 'string' || !input.from.trim())
    return 'has no source path'
  const status = input.status ?? 301
  if (!STATUSES.has(status))
    return `uses status ${status}; allowed: ${[...STATUSES].join(', ')}`
  const match = input.match ?? (input.from.endsWith('/**') ? 'prefix' : 'exact')
  if (!['exact', 'prefix', 'regex'].includes(match))
    return `uses unknown match type "${match}"`

  let from = input.from.trim()
  if (match === 'regex') {
    from = from.replace(/^\^/, '').replace(/(^|[^\\])\$$/, '$1')
    const safety = checkRegex(from)
    if (!safety.ok)
      return `has an unsafe or invalid pattern: ${safety.reason}`
  }
  else {
    if (isAbsolute(from))
      return 'must use a path as its source, not a full URL'
    if (from.includes('?'))
      return 'has a query string in its source; rules match the path only'
    from = stripSlash(canonicalPath(match === 'prefix' ? from.replace(/\/\*\*$/, '') : from))
    if (from.includes('*'))
      return 'has a wildcard in the middle; use a trailing /** or match: "regex"'
    if (match === 'prefix' && from === '/')
      return 'would redirect the whole site'
  }

  const rule: RedirectRule = { from, status, match, query: input.query ?? 'preserve' }
  if (isGone(status)) {
    return input.to ? `has a destination, but status ${status} means the page is gone` : rule
  }

  let to = input.to?.trim()
  if (!to)
    return 'has no destination'
  if (match === 'prefix' && to.endsWith('/**')) {
    rule.keepRest = true
    to = to.slice(0, -3) || '/'
  }
  if (to.startsWith('//') || to.startsWith('/\\'))
    return 'has a protocol-relative destination; write the full https:// address'
  if (isAbsolute(to)) {
    let url: URL
    try {
      url = new URL(to)
    }
    catch {
      return 'has an invalid destination'
    }
    if (!/^https?:$/.test(url.protocol))
      return `has a destination with the ${url.protocol} scheme`
    if (url.username || url.password)
      return 'has a destination containing a username or password'
    if (/\$\d/.test(to.split('/').slice(0, 3).join('/')))
      return 'builds the destination host from the visitor\'s URL'
    if (!options.allowedHosts?.some(h => h.toLowerCase() === url.host))
      return `sends visitors to ${url.host}, which is not in allowedHosts`
    rule.to = to
  }
  else {
    if (!to.startsWith('/'))
      return 'has a destination that does not start with /'
    rule.to = to
  }
  return rule
}

function resolve(rule: RedirectRule, captures: string[], rest: string, query: string): string {
  const template = rule.to!
  const hashAt = template.indexOf('#')
  const hash = hashAt < 0 ? '' : template.slice(hashAt)
  const split = splitPath(template)
  const fill = (text: string) => text.replace(/\$(\d)/g, (_, n: string) => captures[Number(n)] ?? '')

  let origin = ''
  let path = split.path
  if (isAbsolute(path)) {
    const slash = path.indexOf('/', path.indexOf('//') + 2)
    origin = slash < 0 ? path : path.slice(0, slash)
    path = slash < 0 ? '/' : path.slice(slash)
  }
  path = rule.match === 'regex' ? fill(path) : path
  if (rule.keepRest && rest)
    path = `${stripSlash(path) === '/' ? '' : stripSlash(path)}${rest}`
  // canonicalPath guarantees exactly one leading slash and no control characters.
  path = canonicalPath(path)
  const own = rule.match === 'regex'
    ? split.query.replace(/\$(\d)/g, (_, n: string) => (captures[Number(n)] ?? '').replace(/[&=+#]/g, encodeURIComponent))
    : split.query
  const merged = rule.query === 'drop' ? own : mergeQuery(own, query)
  return `${origin}${path}${merged ? `?${merged}` : ''}${hash}`
}

/** Exact rules win, then the longest prefix, then regular expressions in order. */
export function createMatcher(rules: RedirectRule[]): Matcher {
  const exact = new Map<string, RedirectRule>()
  const prefixes = new Map<string, RedirectRule>()
  const patterns: { rule: RedirectRule, regex: RegExp }[] = []
  for (const rule of rules) {
    if (rule.match === 'exact') {
      if (!exact.has(rule.from))
        exact.set(rule.from, rule)
    }
    else if (rule.match === 'prefix') {
      if (!prefixes.has(rule.from))
        prefixes.set(rule.from, rule)
    }
    else {
      patterns.push({ rule, regex: new RegExp(`^(?:${rule.from})$`) })
    }
  }

  function find(path: string): { rule: RedirectRule, captures: string[], rest: string } | undefined {
    const hit = exact.get(path)
    if (hit)
      return { rule: hit, captures: [], rest: '' }
    if (prefixes.size) {
      for (let end = path.length; end > 0; end = path.lastIndexOf('/', end - 1)) {
        const rule = prefixes.get(path.slice(0, end))
        if (rule)
          return { rule, captures: [], rest: path.slice(end) }
      }
    }
    if (path.length <= MAX_REGEX_PATH) {
      for (const { rule, regex } of patterns) {
        const found = regex.exec(path)
        if (found)
          return { rule, captures: found.map(c => c ?? ''), rest: '' }
      }
    }
  }

  return {
    match(rawPath, query = '') {
      const path = stripSlash(canonicalPath(rawPath))
      const found = find(path)
      if (!found)
        return undefined
      const { rule } = found
      if (isGone(rule.status))
        return { status: rule.status, rule }
      const location = resolve(rule, found.captures, found.rest, query)
      // Never answer a request with a redirect to itself.
      if (location.startsWith('/') && stripSlash(splitPath(location).path) === path)
        return undefined
      return { status: rule.status, location, rule }
    },
  }
}

/** Follows internal redirects from a path. */
export function trace(matcher: Matcher, start: string): { hops: RedirectResult[], loop: boolean } {
  const hops: RedirectResult[] = []
  const seen = new Set([stripSlash(canonicalPath(start))])
  let { path, query } = splitPath(start)
  while (true) {
    const result = matcher.match(path, query)
    if (!result)
      return { hops, loop: false }
    hops.push(result)
    if (!result.location?.startsWith('/'))
      return { hops, loop: false }
    ;({ path, query } = splitPath(result.location))
    path = stripSlash(path)
    if (seen.has(path) || hops.length >= MAX_HOPS)
      return { hops, loop: true }
    seen.add(path)
  }
}

export interface CompiledRedirects {
  rules: RedirectRule[]
  findings: Finding[]
}

/** Validates a rule set, reports problems and shortens permanent chains. */
export function compileRedirects(inputs: RedirectRuleInput[], options: RedirectOptions = {}): CompiledRedirects {
  const findings: Finding[] = []
  const add = (severity: Finding['severity'], code: string, target: string, message: string, fix?: string) =>
    findings.push({ severity, code, target, message, fix, evidence: 'technical' })

  const seen = new Map<string, RedirectRule>()
  const rules: RedirectRule[] = []
  for (const [index, input] of inputs.entries()) {
    const rule = normalizeRule(input, options)
    const label = typeof input?.from === 'string' && input.from ? input.from : `rule ${index + 1}`
    if (typeof rule === 'string') {
      add('error', 'redirect-invalid', label, `Redirect "${label}" ${rule}.`)
      continue
    }
    if (rule.match === 'exact' && rule.to?.startsWith('/') && stripSlash(canonicalPath(splitPath(rule.to).path)) === rule.from) {
      add('error', 'redirect-loop', rule.from, `Redirect "${rule.from}" points to itself.`)
      continue
    }
    const key = `${rule.match}:${rule.from}`
    const earlier = seen.get(key)
    if (earlier) {
      const same = earlier.to === rule.to && earlier.status === rule.status
      add(same ? 'info' : 'error', same ? 'redirect-duplicate' : 'redirect-conflict', rule.from, same
        ? `Redirect "${rule.from}" is listed twice.`
        : `Redirect "${rule.from}" has two different destinations: ${earlier.to ?? earlier.status} and ${rule.to ?? rule.status}.`)
      continue
    }
    seen.set(key, rule)
    rules.push(rule)
  }

  const matcher = createMatcher(rules)
  const known = new Set([...options.knownPaths ?? []].map(p => stripSlash(canonicalPath(p))))
  const loops = new Set<RedirectRule>()
  const shortened = new Map<RedirectRule, string>()
  for (const rule of rules) {
    if (rule.match === 'regex') {
      if (rule.to && !/\$\d/.test(rule.to) && rule.to.startsWith('/')) {
        const { path } = splitPath(rule.to)
        if (new RegExp(`^(?:${rule.from})$`).test(canonicalPath(path)))
          add('warn', 'redirect-self-match', rule.from, `Pattern "${rule.from}" also matches its own destination. The module skips that request, but Cloudflare or a proxy might not.`)
        else if (trace(matcher, path).loop)
          loops.add(rule)
      }
      continue
    }
    // A probe segment shows what a prefix rule does to the pages below it.
    const start = rule.match === 'prefix' ? `${rule.from}/__probe__` : rule.from
    const { hops, loop } = trace(matcher, start)
    if (loop) {
      loops.add(rule)
      continue
    }
    if (hops.length > 1) {
      const last = hops.at(-1)!
      const permanent = hops.every(h => (h.status === 301 || h.status === 308) && h.rule.query === 'preserve')
      if (rule.match === 'exact' && permanent && last.location) {
        shortened.set(rule, last.location)
        add('info', 'redirect-chain-shortened', rule.from, `"${rule.from}" went through ${hops.length} redirects. It now goes straight to ${last.location}.`)
      }
      else {
        add('warn', 'redirect-chain', rule.from, `"${rule.from}" goes through ${hops.length} redirects.`, 'Point the first rule at the final address.')
      }
    }
    if (known.has(rule.from))
      add('warn', 'redirect-hides-page', rule.from, `"${rule.from}" is a live page, but a redirect hides it.`)
  }
  for (const rule of loops)
    add('error', 'redirect-loop', rule.from, `Redirect "${rule.from}" never ends: it leads back to a page already visited.`, 'Remove one of the rules in the loop.')

  return {
    findings,
    rules: rules.filter(r => !loops.has(r)).map(r => shortened.has(r) ? { ...r, to: shortened.get(r)! } : r),
  }
}
