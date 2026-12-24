import { createError, defineEventHandler, getMethod, sendRedirect, setResponseStatus } from 'h3'
// @ts-expect-error virtual file written by the module
import { base, rules, trailingSlash } from '#ultimate-seo/config.mjs'
import type { RedirectRule } from '../../core/types'
import { createMatcher } from '../../core/redirects'
import { slashTarget } from '../../core/slash'
import { splitPath, withBasePath } from '../../core/url'

const matcher = createMatcher(rules as RedirectRule[])

export default defineEventHandler((event) => {
  const { path, query } = splitPath(event.path)
  const read = getMethod(event) === 'GET' || getMethod(event) === 'HEAD'
  const hit = matcher.match(path, query)
  // 301 and 302 let browsers turn a POST into a GET, which would lose form data.
  if (hit && (read || hit.status === 307 || hit.status === 308)) {
    if (!hit.location) {
      event.context.ultimateSeoHandled = true
      setResponseStatus(event, hit.status)
      throw createError({
        statusCode: hit.status,
        statusMessage: hit.status === 410 ? 'Gone' : 'Unavailable For Legal Reasons',
      })
    }
    return sendRedirect(event, hit.location.startsWith('/') ? withBasePath(hit.location, base) : hit.location, hit.status)
  }
  if (read) {
    const target = slashTarget(path, trailingSlash)
    if (target)
      return sendRedirect(event, withBasePath(target, base) + (query ? `?${query}` : ''), 301)
  }
})
