import type { Finding, PageRecord, PinImageFact, PinLedger, PinSource } from '../runtime/core'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'pathe'
import { checkPinPages, checkPins, isAllowed, onSite, parseRobots, readImage } from '../runtime/core'

export interface SavedPins { site: string, boards: string[], ledger: string, inFeed: string[], pins: PinSource[] }

/** What the module saved about Pins during the last build. */
export async function loadPins(cwd: string): Promise<SavedPins> {
  const file = resolve(cwd, '.data/ultimate-seo/pins.json')
  if (!existsSync(file))
    throw new Error('No Pin details were found. Set ultimateSeo.pinterest.enabled to true and build the site first.')
  return JSON.parse(await readFile(file, 'utf8')) as SavedPins
}

export async function loadLedger(file: string): Promise<PinLedger> {
  if (!existsSync(file))
    return { version: 1, pins: [] }
  const ledger = JSON.parse(await readFile(file, 'utf8')) as PinLedger
  if (ledger.version !== 1 || !Array.isArray(ledger.pins))
    throw new Error(`${file} is not a Pin record.`)
  return ledger
}

/** Asks for each Pin image the way Pinterest would, and reads what comes back. */
export async function fetchImages(pins: PinSource[], site: string, origin: string, request: typeof fetch = fetch): Promise<{ images: Map<string, PinImageFact>, findings: Finding[] }> {
  const images = new Map<string, PinImageFact>()
  const findings: Finding[] = []
  const list = [...new Set(pins.flatMap(p => [...p.main ? [p.main] : [], ...p.variants]).map(d => d.image).filter(Boolean))]
  for (const image of list) {
    const full = new URL(onSite(site, image))
    const url = full.origin === new URL(site).origin ? new URL(full.pathname + full.search, origin) : full
    try {
      const response = await request(url, { headers: { 'user-agent': 'nuxt-ultimate-seo-probe/0.1 (+read-only SEO check)', 'accept': 'image/*' }, signal: AbortSignal.timeout(20_000) })
      const bytes = new Uint8Array(await response.arrayBuffer())
      const info = readImage(bytes)
      // A site that answers every address with a page has no such image either.
      const found = response.ok && info.type !== 'unknown'
      images.set(image, { ...info, found, bytes: bytes.length, hash: createHash('sha256').update(bytes).digest('hex') })
      const type = response.headers.get('content-type') ?? ''
      if (found && !type.startsWith('image/'))
        findings.push({ severity: 'warn', code: 'pin-image-header', evidence: 'technical', target: image, message: `${image} is an image but is sent as "${type || 'no type'}".` })
    }
    catch (error) {
      findings.push({ severity: 'warn', code: 'pin-image-unread', evidence: 'technical', target: image, message: `${image} could not be read: ${(error as Error).message}.` })
    }
  }
  return { images, findings }
}

export async function auditPins(saved: SavedPins, pages: PageRecord[], origin: string): Promise<Finding[]> {
  const { images, findings } = await fetchImages(saved.pins, saved.site, origin)
  const robots = parseRobots(await fetch(new URL('/robots.txt', origin), { signal: AbortSignal.timeout(20_000) }).then(r => r.ok ? r.text() : '', () => ''))
  const blocked = [...images.keys()].filter(i => new URL(onSite(saved.site, i)).origin === new URL(saved.site).origin && !isAllowed(robots, 'Pinterestbot', new URL(onSite(saved.site, i)).pathname).allowed)
  if (blocked.length)
    findings.push({ severity: 'error', code: 'pin-image-robots', evidence: 'pinterest-documented', target: blocked[0], message: `robots.txt stops Pinterestbot from reading ${blocked.length} Pin image(s), for example ${blocked[0]}.` })
  return [...checkPins(saved.pins, { images, boards: saved.boards, feeds: saved.inFeed.length > 0, live: true }), ...findings, ...checkPinPages(pages)]
}
