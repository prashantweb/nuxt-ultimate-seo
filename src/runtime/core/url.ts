const UNRESERVED = /^[\w.~-]$/

/** Control characters, which must never reach a `Location` header. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001F\u007F]/g

/**
 * One canonical *encoded* spelling for a path, so `/café` equals `/caf%C3%A9`.
 * It never decodes reserved characters and never decodes twice, so `%2F` and
 * `%252F` stay distinct and cannot be used to slip past a rule.
 */
export function canonicalPath(input: string): string {
  let path = input.replace(CONTROL, '').replace(/\\/g, '%5C')
  path = path.replace(/%([0-9a-f]{2})/gi, (_, hex: string) => {
    const char = String.fromCharCode(Number.parseInt(hex, 16))
    return UNRESERVED.test(char) ? char : `%${hex.toUpperCase()}`
  })
  path = path.replace(/%(?![0-9A-F]{2})/g, '%25')
  path = path.replace(/[^\u0021-\u007E]+/g, (chunk) => {
    try {
      return encodeURIComponent(chunk)
    }
    catch {
      return '' // lone surrogate
    }
  })
  // `//host` is a protocol-relative URL. A path may only start with one slash.
  return `/${path.replace(/^\/+/, '')}`
}

export function splitPath(url: string): { path: string, query: string } {
  const noHash = url.split('#', 1)[0]!
  const at = noHash.indexOf('?')
  return at < 0
    ? { path: noHash, query: '' }
    : { path: noHash.slice(0, at), query: noHash.slice(at + 1) }
}

export function stripSlash(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, '') || '/' : path
}

export function isAbsolute(url: string): boolean {
  return /^[a-z][a-z\d+.-]*:/i.test(url) || url.startsWith('//')
}

/** Merge query strings. Keys already in the target win. */
export function mergeQuery(target: string, incoming: string): string {
  if (!incoming)
    return target
  const own = new Set(target.split('&').filter(Boolean).map(p => p.split('=', 1)[0]))
  const extra = incoming.replace(CONTROL, '').split('&').filter(p => p && !own.has(p.split('=', 1)[0]!))
  return [target, ...extra].filter(Boolean).join('&')
}

export function withBasePath(path: string, base = '/'): string {
  const clean = stripSlash(base)
  return clean === '/' ? path : `${clean}${path === '/' ? '/' : path}`
}
