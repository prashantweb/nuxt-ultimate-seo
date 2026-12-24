import { canonicalPath, stripSlash } from '../runtime/core'

/**
 * Splits the address of a site into its host and the path it lives under, so
 * `https://example.com/shop/` is read as the site at `/shop`, not the whole host.
 */
export function readAddress(input: string): { origin: string, base: string } {
  const full = /^https?:\/\//i.test(input) ? input : `https://${input}`
  if (!URL.canParse(full))
    throw new Error(`"${input}" is not a site address.`)
  const url = new URL(full)
  const base = stripSlash(canonicalPath(url.pathname))
  return { origin: url.origin, base: base === '/' ? '' : base }
}

/** True for paths of the site itself, not of a neighbour on the same host. */
export const isInside = (path: string, base: string) => !base || path === base || path.startsWith(`${base}/`)
