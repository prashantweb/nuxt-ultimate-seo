import { canonicalPath } from './url'

export type TrailingSlash = 'strip' | 'add' | 'ignore'

/** Where a path should redirect so each page has one address, if anywhere. */
export function slashTarget(rawPath: string, policy: TrailingSlash): string | undefined {
  if (policy === 'ignore')
    return undefined
  const path = canonicalPath(rawPath)
  if (path === '/' || /^\/(?:_|api(?:\/|$)|cdn-cgi\/|\.well-known\/)/.test(path))
    return undefined
  if (policy === 'strip')
    return path.endsWith('/') ? canonicalPath(path.replace(/\/+$/, '')) : undefined
  return path.endsWith('/') || /\.[a-z\d]+$/i.test(path) ? undefined : `${path}/`
}
