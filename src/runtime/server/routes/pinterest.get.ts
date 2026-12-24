import { createError, defineEventHandler, getRouterParam, setResponseHeaders } from 'h3'
// @ts-expect-error virtual file written by the module
import { pinterest } from '#ultimate-seo/config.mjs'
import type { FeedPlan } from '../../core/pinterest'
import { boardFeed } from '../../core/pinterest'

const { site, name, path, feeds } = pinterest as { site: string, name: string, path: string, feeds: FeedPlan[] }

export default defineEventHandler((event) => {
  let file = getRouterParam(event, 'file') ?? ''
  try {
    file = decodeURIComponent(file)
  }
  catch {
    file = ''
  }
  const feed = file.endsWith('.xml') ? feeds.find(f => f.slug === file.slice(0, -4)) : undefined
  if (!feed)
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  setResponseHeaders(event, { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=900' })
  // A page dated in the future joins the feed on its day.
  const today = new Date().toISOString().slice(0, 10)
  return boardFeed(feed.pins.filter(p => p.date <= today), { site, name, board: feed.board, self: `${path}/${encodeURIComponent(feed.slug)}.xml` })
})
