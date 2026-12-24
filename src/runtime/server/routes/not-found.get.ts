import { createError, defineEventHandler, getRequestHeader, setResponseHeaders } from 'h3'
import { useRuntimeConfig } from 'nitropack/runtime'
// @ts-expect-error virtual file written by the module
import { devKey } from '#ultimate-seo/config.mjs'
import { readAll } from '../utils/not-found-store'

async function digest(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

/** Compares hashes so the time taken says nothing about the token. */
async function matches(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([digest(given), digest(expected)])
  let difference = 0
  for (let i = 0; i < a.length; i++)
    difference |= a[i]! ^ b[i]!
  return difference === 0
}

export default defineEventHandler(async (event) => {
  setResponseHeaders(event, { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' })
  const expected = (useRuntimeConfig(event).ultimateSeo as { token?: string } | undefined)?.token
  const given = getRequestHeader(event, 'authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  // In development the panel has a key of its own, made anew at every start.
  const allowed = !!given && ((!!expected && await matches(given, String(expected))) || (import.meta.dev && !!devKey && await matches(given, devKey)))
  if (!allowed) {
    event.context.ultimateSeoHandled = true
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }
  return { entries: await readAll() }
})
