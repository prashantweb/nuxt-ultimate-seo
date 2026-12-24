import type { Finding, PageRecord } from '../runtime/core'
import { compareRendered, readPage, stripSlash } from '../runtime/core'
import { openBrowser } from './browser'

/** One page of each kind first, since pages of a kind share their code. */
export function pickPages(paths: string[], max: number): string[] {
  const kinds = new Map<string, string[]>()
  for (const path of paths) {
    const parts = path.split('/').filter(Boolean)
    const kind = parts.length > 1 ? parts[0]! : path
    kinds.set(kind, [...kinds.get(kind) ?? [], path])
  }
  const picked: string[] = []
  for (let round = 0; picked.length < Math.min(max, paths.length); round++) {
    for (const list of kinds.values()) {
      if (list[round] && picked.length < max)
        picked.push(list[round]!)
    }
  }
  return picked
}

export async function checkRendered(origin: string, site: string, paths: string[], browserPath: string): Promise<{ findings: Finding[], checked: number }> {
  const findings: Finding[] = []
  let checked = 0
  const browser = await openBrowser(browserPath)
  try {
    for (const path of paths) {
      const load = async (): Promise<PageRecord | undefined> => {
        const response = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(20_000) })
        const body = await response.text()
        return response.status === 200 ? readPage(body, { url: site + path }) : undefined
      }
      try {
        const [first, again] = [await load(), await load()]
        if (!first || !again)
          continue
        const shown = await browser.read(origin + path)
        // A slash more or less is the same page, and the live check reports it.
        if (new URL(shown.url).origin !== origin || stripSlash(new URL(shown.url).pathname) !== stripSlash(path)) {
          findings.push({ code: 'rendered-moved', severity: 'warn', evidence: 'technical', target: path, message: `JavaScript sends visitors from ${path} to ${shown.url}.`, fix: 'Use a server redirect.' })
          continue
        }
        checked++
        if (!shown.settled)
          findings.push({ code: 'rendered-restless', severity: 'info', evidence: 'technical', target: path, message: `${path} was still changing after 20 seconds, so it was compared as it stood.` })
        if (shown.errors.length)
          findings.push({ code: 'rendered-error', severity: 'warn', evidence: 'technical', target: path, message: `${path} has ${shown.errors.length} JavaScript error(s): ${shown.errors[0]!.slice(0, 200)}.` })
        const { pushes, shift, overflow, wide } = shown.layout
        if (pushes)
          findings.push({ code: 'back-button', severity: 'warn', evidence: 'google-documented', target: path, message: `${path} adds ${pushes} step(s) to the browser history before anyone clicks, which can trap the back button.`, fix: 'Use history.replaceState, or wait for a click. Google\'s spam policy names this practice.' })
        if (overflow > 4)
          findings.push({ code: 'phone-overflow', severity: 'warn', evidence: 'google-documented', target: path, message: `${path} is ${Math.round(overflow)} pixels wider than a phone screen${wide ? `, starting with <${wide}>` : ''}.`, fix: 'Let wide parts shrink, wrap or scroll on their own.' })
        if (shift > 0.1)
          findings.push({ code: 'layout-shift', severity: 'warn', evidence: 'google-documented', target: path, message: `The layout of ${path} jumps while it loads (${shift.toFixed(2)}; good is 0.1 or less).`, fix: 'Reserve space for images, embeds and fonts.' })
        findings.push(...compareRendered(first, readPage(shown.html, { url: site + path }), again))
      }
      catch (error) {
        findings.push({ code: 'page-unreachable', severity: 'error', evidence: 'technical', target: path, message: `${path} could not be compared: ${(error as Error).message}` })
      }
    }
  }
  finally {
    await browser.close()
  }
  return { findings, checked }
}
