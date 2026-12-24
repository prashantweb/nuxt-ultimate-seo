import type { PathMap, PrivatePage, PublicFile } from '../runtime/core'
import { existsSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { basename, dirname, join, relative, resolve } from 'pathe'
import { mapContentPath, textSample, withBasePath } from '../runtime/core'
import { readAddress } from './address'

const MAX_FILE = 20 * 1024 * 1024
const MAX_DUMP = 200 * 1024 * 1024
const READ = /\.(?:html|xml|txt|md|json|js|mjs|csv)$/

interface Site { collections: string[], paths: PathMap, base?: string }
interface Saved { file: string }

async function json<T>(file: string): Promise<T | undefined> {
  return existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) as T : undefined
}

/** Nuxt Content's data file is gzip in base64. It is only read as text, never run. */
export function readDump(text: string): string {
  try {
    return gunzipSync(Buffer.from(text.trim(), 'base64'), { maxOutputLength: MAX_DUMP }).toString('utf8')
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE')
      throw new Error('A Nuxt Content data file is over 200 MB unpacked, so it was not checked.', { cause: error })
    return text
  }
}

/** Markdown files that the last build did not publish. */
export async function findPrivate(cwd: string): Promise<PrivatePage[]> {
  const content = resolve(cwd, 'content')
  if (!existsSync(content))
    return []
  const site = await json<Site>(resolve(cwd, '.data/ultimate-seo/site.json'))
  const saved = await json<Saved[]>(resolve(cwd, '.data/ultimate-seo/documents.json')) ?? []
  const published = new Set(saved.map(s => resolve(cwd, s.file)))
  const folders = new Set([...published].map(f => dirname(f)))
  const drafts: PrivatePage[] = []
  for (const entry of await readdir(content, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.md'))
      continue
    const file = resolve(join(entry.parentPath, entry.name))
    const text = await readFile(file, 'utf8')
    const front = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? ''
    const marked = /^draft:\s*["']?(?:true|yes)\b/im.test(front) || /^published:\s*["']?(?:false|no)\b/im.test(front)
    // A neighbour of published pages that was not published itself is private too.
    const left = !published.has(file) && folders.has(dirname(file))
    if (!marked && !left)
      continue
    const name = relative(content, file)
    const path = `/${name.replace(/\.md$/, '').split('/').map(p => p.replace(/^\d+\./, '')).join('/')}`.replace(/\/index$/, '') || '/'
    const mapped = mapContentPath(path, site?.paths ?? {})
    drafts.push({ path: withBasePath(mapped ?? path, site?.base), file: name, sample: textSample(text) })
  }
  return drafts
}

/** Everything in a build folder that visitors can fetch as text. */
export async function readPublicFolder(dir: string): Promise<{ files: PublicFile[], skipped: string[] }> {
  const files: PublicFile[] = []
  const skipped: string[] = []
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    const file = join(entry.parentPath, entry.name)
    const name = `/${relative(dir, file)}`
    // Server code and Cloudflare's own files are not served.
    if (!entry.isFile() || !READ.test(entry.name) || /^\/_worker\.js|^\/_(?:headers|redirects|routes\.json)$/.test(name))
      continue
    if ((await stat(file)).size > MAX_FILE) {
      skipped.push(name)
      continue
    }
    const text = await readFile(file, 'utf8')
    files.push({ name, text: basename(file) === 'sql_dump.txt' ? readDump(text) : text })
  }
  return { files, skipped }
}

/** The same kinds of file on a running site. */
export async function readPublicSite(address: string, cwd: string, pages: string[]): Promise<PublicFile[]> {
  const site = await json<Site>(resolve(cwd, '.data/ultimate-seo/site.json'))
  const { origin, base } = readAddress(address)
  const names = [...pages, ...['/llms.txt', '/llms-full.txt', '/sitemap.xml', '/rss.xml', '/feed.xml', '/atom.xml', ...(site?.collections ?? []).map(c => `/__nuxt_content/${encodeURIComponent(c)}/sql_dump.txt`)].map(name => base + name)]
  const files: PublicFile[] = []
  for (const name of new Set(names)) {
    const response = await fetch(origin + name, { redirect: 'manual', signal: AbortSignal.timeout(20_000) }).catch(() => undefined)
    if (!response?.ok) {
      await response?.body?.cancel()
      continue
    }
    if (Number(response.headers.get('content-length') ?? 0) > MAX_FILE) {
      await response.body?.cancel()
      continue
    }
    const text = await response.text()
    files.push({ name, text: name.endsWith('/sql_dump.txt') ? readDump(text) : text })
  }
  return files
}
