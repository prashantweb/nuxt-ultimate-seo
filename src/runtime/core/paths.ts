import { canonicalPath, stripSlash } from './url'

/**
 * Where a content file is really shown. A key ending in `/**` covers a folder.
 * `false` means the file has no page of its own.
 */
export type PathMap = Record<string, string | false>

/** The longest matching rule wins. Returns undefined for files without a page. */
export function mapContentPath(path: string, map: PathMap): string | undefined {
  const clean = stripSlash(canonicalPath(path))
  let best: { size: number, result: string | undefined } | undefined
  for (const [from, to] of Object.entries(map)) {
    const folder = from.endsWith('/**')
    const base = stripSlash(canonicalPath(folder ? from.slice(0, -3) || '/' : from))
    const inside = base === '/' ? clean : clean.slice(base.length)
    if (clean !== base && !(folder && (base === '/' || clean.startsWith(`${base}/`))))
      continue
    const size = base.length * 2 + (folder ? 0 : 1)
    if (best && best.size >= size)
      continue
    if (to === false)
      best = { size, result: undefined }
    else if (folder && to.endsWith('/**'))
      best = { size, result: stripSlash(canonicalPath(`${stripSlash(to.slice(0, -3) || '/')}${clean === base ? '' : inside}`)) }
    else
      best = { size, result: stripSlash(canonicalPath(to)) }
  }
  return best ? best.result : clean
}

/** Tests a path against a Nuxt page such as `/articles/:slug()` or `/:all(.*)*`. */
export function pageMatches(pattern: string, path: string): boolean {
  const parts = stripSlash(pattern).split('/').filter(Boolean)
  const given = stripSlash(path).split('/').filter(Boolean)
  const walk = (i: number, j: number): boolean => {
    if (i === parts.length)
      return j === given.length
    const part = parts[i]!
    if (!part.includes(':'))
      return given[j] !== undefined && stripSlash(canonicalPath(`/${part}`)) === `/${given[j]}` && walk(i + 1, j + 1)
    const many = /[*+]$/.test(part)
    const optional = /[*?]$/.test(part)
    if (optional && walk(i + 1, j))
      return true
    if (given[j] === undefined)
      return false
    return walk(i + 1, j + 1) || (many && walk(i, j + 1))
  }
  return walk(0, 0)
}
