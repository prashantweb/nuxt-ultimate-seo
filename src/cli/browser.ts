import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import process from 'node:process'
import { join } from 'pathe'

const PLACES = [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap(p => [
    `${p}/Google/Chrome/Application/chrome.exe`,
    `${p}/Microsoft/Edge/Application/msedge.exe`,
  ]),
]

export function findBrowser(own = ''): string {
  const found = own || process.env.CHROME_PATH || PLACES.find(p => existsSync(p))
  if (!found || !existsSync(found))
    throw new Error(own ? `No browser was found at ${own}.` : 'Chrome or Edge was not found. Give its location with --browser.')
  return found
}

/** Counts as settled once Nuxt has taken over and the page has stopped changing. */
const SETTLED = `(() => {
  const app = window.useNuxtApp && (() => { try { return window.useNuxtApp() } catch { return undefined } })()
  return JSON.stringify([document.readyState === 'complete' && !(app && app.isHydrating), document.documentElement.outerHTML.length])
})()`

/** Counts history entries a page adds by itself, and how far its layout jumps. */
const WATCH = `(() => {
  const seen = { pushes: 0, shift: 0 }
  Object.defineProperty(window, '__seoSeen', { value: seen })
  const push = history.pushState
  history.pushState = function (state, title, url) {
    if (!(navigator.userActivation && navigator.userActivation.hasBeenActive)) seen.pushes++
    return push.apply(this, arguments)
  }
  try {
    new PerformanceObserver(list => { for (const e of list.getEntries()) if (!e.hadRecentInput) seen.shift += e.value }).observe({ type: 'layout-shift', buffered: true })
  } catch {}
})()`
const LAYOUT = `(() => {
  const width = document.documentElement.clientWidth
  const extra = Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0) - width
  let wide = ''
  if (extra > 4) {
    const el = [...document.querySelectorAll('body *')].find(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > width + 4 && getComputedStyle(e).position !== 'fixed' })
    if (el) wide = el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/)[0] : '')
  }
  const style = s => getComputedStyle(s).overflowX
  const clipped = [document.documentElement, document.body].some(e => e && ['hidden', 'clip'].includes(style(e)))
  return JSON.stringify({ ...(window.__seoSeen || { pushes: 0, shift: 0 }), overflow: clipped ? 0 : Math.max(0, extra), wide })
})()`

export interface Layout { pushes: number, shift: number, overflow: number, wide: string }

export interface Browser {
  /** The page's HTML after its JavaScript has run. */
  read: (url: string) => Promise<{ html: string, url: string, settled: boolean, errors: string[], layout: Layout }>
  close: () => Promise<void>
}

type Reply = { id?: number, method?: string, sessionId?: string, params?: Record<string, unknown>, result?: Record<string, unknown>, error?: { message: string } }

/** Drives an installed browser with a fresh, empty profile. */
export async function openBrowser(path: string, timeout = 20_000): Promise<Browser> {
  const profile = await mkdtemp(join(tmpdir(), 'ultimate-seo-'))
  const root = process.getuid?.() === 0
  const child = spawn(path, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--mute-audio', ...(root ? ['--no-sandbox'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const close = async () => {
    if (child.exitCode === null) {
      const gone = new Promise(resolve => child.once('close', resolve))
      child.kill('SIGKILL')
      await gone
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
  try {
    const address = await new Promise<string>((resolve, reject) => {
      let text = ''
      const timer = setTimeout(() => reject(new Error('The browser did not start in time.')), timeout)
      child.stderr!.on('data', (data) => {
        text += data
        const found = /DevTools listening on (ws:\S+)/.exec(text)
        if (found) {
          clearTimeout(timer)
          resolve(found[1]!)
        }
      })
      child.once('error', reject)
      child.once('close', () => reject(new Error(`The browser stopped: ${text.slice(-300)}`)))
    })
    const socket = new WebSocket(address)
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true })
      socket.addEventListener('error', () => reject(new Error('The browser did not answer.')), { once: true })
    })
    let next = 1
    const waiting = new Map<number, { resolve: (value: Record<string, unknown>) => void, reject: (error: Error) => void }>()
    const listeners = new Set<(reply: Reply) => void>()
    socket.addEventListener('message', ({ data }) => {
      const reply = JSON.parse(String(data)) as Reply
      if (reply.id === undefined) {
        listeners.forEach(l => l(reply))
        return
      }
      const call = waiting.get(reply.id)
      waiting.delete(reply.id)
      if (reply.error)
        call?.reject(new Error(reply.error.message))
      else
        call?.resolve(reply.result ?? {})
    })
    socket.addEventListener('close', () => {
      waiting.forEach(w => w.reject(new Error('The browser closed.')))
      waiting.clear()
    })
    const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string) => new Promise<Record<string, unknown>>((resolve, reject) => {
      const id = next++
      waiting.set(id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params, sessionId }))
    })

    return {
      close,
      async read(url) {
        const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
        const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }) as { sessionId: string }
        const errors: string[] = []
        const listen = (reply: Reply) => {
          if (reply.sessionId === sessionId && reply.method === 'Runtime.exceptionThrown') {
            const { exceptionDetails: d } = reply.params as { exceptionDetails: { text: string, exception?: { description?: string } } }
            errors.push((d.exception?.description ?? d.text).split('\n')[0]!)
          }
        }
        listeners.add(listen)
        try {
          const run = async (expression: string) => ((await send('Runtime.evaluate', { expression, returnByValue: true }, sessionId)) as { result: { value?: string } }).result.value ?? ''
          await send('Page.enable', {}, sessionId)
          await send('Runtime.enable', {}, sessionId)
          // Google reads the phone version of a page.
          await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId)
          await send('Page.addScriptToEvaluateOnNewDocument', { source: WATCH }, sessionId)
          const { errorText } = await send('Page.navigate', { url }, sessionId) as { errorText?: string }
          if (errorText)
            throw new Error(`The browser could not open ${url}: ${errorText}.`)
          const end = Date.now() + timeout
          let same = 0
          let size = -1
          while (Date.now() < end && same < 4) {
            await new Promise(resolve => setTimeout(resolve, 250))
            const [ready, now] = JSON.parse(await run(SETTLED).catch(() => '') || '[false,0]') as [boolean, number]
            same = ready && now === size ? same + 1 : 0
            size = now
          }
          return { html: await run('document.documentElement.outerHTML'), url: await run('location.href'), settled: same >= 4, errors, layout: JSON.parse(await run(LAYOUT) || '{"pushes":0,"shift":0,"overflow":0,"wide":""}') as Layout }
        }
        finally {
          listeners.delete(listen)
          await send('Target.closeTarget', { targetId }).catch(() => {})
        }
      },
    }
  }
  catch (error) {
    await close()
    throw error
  }
}
