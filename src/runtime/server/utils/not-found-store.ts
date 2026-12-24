import { useStorage } from 'nitropack/runtime'
// @ts-expect-error virtual file written by the module
import { notFound } from '#ultimate-seo/config.mjs'
import type { NotFoundEntry } from '../../core/not-found'
import { createNotFoundLog, mergeNotFound } from '../../core/not-found'

const PREFIX = 'ultimate-seo:404:'
const KEEP_SECONDS = 30 * 24 * 60 * 60

export const log = createNotFoundLog({ maxEntries: notFound.maxEntries, sampleRate: notFound.sampleRate })

// Each server instance writes only its own key, so two instances never overwrite
// each other. Created on first use: Workers forbid random values at start-up.
let key: string | undefined
let lastFlush = 0

export const ignored = (path: string) => (notFound.ignore as string[]).some(start => path.startsWith(start))

/** Saves the log at most once per interval. Returns nothing when it is not due. */
export function flushIfDue(now: number): Promise<void> | undefined {
  if (!notFound.storage || now - lastFlush < notFound.flushSeconds * 1000)
    return undefined
  lastFlush = now
  key ??= `${PREFIX}${crypto.randomUUID()}`
  return useStorage(notFound.storage).setItem(key, log.list(), { ttl: KEEP_SECONDS }).catch((error: unknown) => {
    console.warn('[ultimate-seo] Could not save the 404 log:', error)
  })
}

export async function readAll(): Promise<NotFoundEntry[]> {
  if (!notFound.storage)
    return mergeNotFound([log.list()])
  const storage = useStorage(notFound.storage)
  const keys = (await storage.getKeys(PREFIX)).filter(k => k !== key).slice(0, 200)
  const saved = await Promise.all(keys.map(k => storage.getItem<NotFoundEntry[]>(k)))
  return mergeNotFound([log.list(), ...saved.filter(Array.isArray) as NotFoundEntry[][]])
}
