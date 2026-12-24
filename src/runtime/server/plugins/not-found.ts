import type { H3Event } from 'h3'
import { getRequestHeader, getResponseStatus } from 'h3'
import { defineNitroPlugin } from 'nitropack/runtime'
import { splitPath } from '../../core/url'
import { flushIfDue, ignored, log } from '../utils/not-found-store'

export default defineNitroPlugin((nitro) => {
  const record = (event: H3Event) => {
    if (event.context.ultimateSeoHandled)
      return
    // Nuxt renders its error page through an inner request to /__nuxt_error.
    const { path } = splitPath(event.path)
    if (path.startsWith('/__nuxt') || path.startsWith('/_nuxt/') || ignored(path))
      return
    event.context.ultimateSeoHandled = true
    const now = Date.now()
    if (!log.record(path, getRequestHeader(event, 'referer'), now))
      return
    const saving = flushIfDue(now)
    if (saving)
      event.waitUntil(saving)
  }
  nitro.hooks.hook('afterResponse', (event) => {
    if (getResponseStatus(event) === 404)
      record(event)
  })
  // Errors thrown while handling a request skip afterResponse.
  nitro.hooks.hook('error', (error, { event }) => {
    if (event && (error as { statusCode?: number }).statusCode === 404)
      record(event)
  })
})
