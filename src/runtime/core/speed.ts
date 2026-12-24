import type { Finding, PageRecord } from './types'

const BIG = 300_000
const name = (src: string) => src.length > 100 ? `${src.slice(0, 97)}...` : src

/**
 * Speed problems that show in the page source. Only a real visit can measure
 * speed, so none of these is an error.
 */
export function checkSpeed(pages: PageRecord[]): Finding[] {
  const findings: Finding[] = []
  const add = (severity: Finding['severity'], code: string, target: string, message: string, fix?: string) =>
    findings.push({ severity, code, target, message, fix, evidence: 'technical' })
  const scripts = new Map<string, string[]>()
  const frames = new Map<string, string[]>()
  const unsized = new Map<string, string[]>()
  const note = (map: Map<string, string[]>, key: string, path: string) => map.set(key, [...map.get(key) ?? [], path])
  const where = (paths: string[]) => paths.length > 1 ? `${paths.length} pages, for example ${paths[0]}` : paths[0]

  for (const page of pages.filter(p => p.status === 200 && !p.redirectedTo)) {
    // Far down the page, lazy loading is right. Near the top it delays the first view.
    const first = page.images.find(i => i.after !== undefined)
    if (first?.lazy && first.after! < 600)
      add('warn', 'image-lazy-top', page.path, `The first image on ${page.path} is near the top but loads lazily: ${name(first.src)}.`, 'If it shows when the page opens, remove loading="lazy" and add fetchpriority="high".')
    new Set(page.load.blocking).forEach(src => note(scripts, src, page.path))
    new Set(page.load.frames).forEach(src => note(frames, src, page.path))
    new Set(page.images.filter(i => !i.sized && i.src && !i.src.startsWith('data:')).map(i => i.src)).forEach(src => note(unsized, src, page.path))
    if (page.load.inlineBytes > BIG)
      add('warn', 'inline-heavy', page.path, `${page.path} carries ${Math.round(page.load.inlineBytes / 1024)} KB of scripts, styles and data inside its HTML.`, 'Load less data for the page, or move it to a file that browsers can keep.')
  }
  for (const [src, paths] of scripts)
    add('warn', 'script-blocking', src, `${name(src)} holds up ${where(paths)} until it has loaded.`, 'Add defer or async to the script.')
  for (const [src, paths] of frames)
    add('info', 'frame-eager', src, `The embedded frame ${name(src) || '(no address)'} loads at once on ${where(paths)}.`, 'If it sits below the first view, add loading="lazy".')
  if (unsized.size) {
    const [src, paths] = [...unsized][0]!
    add('info', 'image-size', src, `${unsized.size} image(s) have no width and height, for example ${name(src)} on ${paths[0]}. The page may jump while they load, unless your CSS keeps the space free.`)
  }
  return findings
}
