import type { Finding } from './types'

export interface PrivatePage {
  /** Address it would have, if published. */
  path: string
  /** Its file inside the content folder. */
  file: string
  /** A run of its own text, long enough not to appear elsewhere by chance. */
  sample?: string
}

export interface PublicFile { name: string, text: string }

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const flat = (value: string) => value
  .replace(/\\u([0-9a-f]{4})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
  .replace(/&(?:#39|#x27|apos|rsquo|lsquo);/gi, '\'')
  .replace(/&(?:quot|#34|ldquo|rdquo);/gi, '"')
  .replace(/&(?:amp|#38);/gi, '&')
  .replace(/[‘’]/g, '\'')
  .replace(/[“”]/g, '"')
  .replace(/\\(["'/])/g, '$1')
  .replace(/''/g, '\'')
  .replace(/\s+/g, ' ')

/** The longest stretch of plain words in a page, without markup. */
export function textSample(markdown: string): string | undefined {
  const runs = markdown
    .replace(/^---\r?\n[\s\S]*?\r?\n---/, '')
    .replace(/```[\s\S]*?```/g, '\n')
    .split(/[\r\n]+|[*_`[\]()<>{}|#\\"&]|:{2,}|https?:\S+/)
    .map(run => flat(run).trim())
    .filter(run => run.length >= 40)
    .sort((a, b) => b.length - a.length)
  return runs[0]?.slice(0, 160)
}

/** Files that exist to list pages. An address in one of these is an invitation. */
const LIST = /llms(?:-full)?\.txt$|(?:sitemap|rss|feed|atom)[^/]*\.xml$|\/__sitemap__\//i

/** Looks for unpublished pages in everything the public can fetch. */
export function checkLeaks(files: PublicFile[], drafts: PrivatePage[], hidden: string[] = []): Finding[] {
  const findings: Finding[] = []
  const prepared = files.map(f => ({ ...f, text: flat(f.text) }))
  const mentions = (text: string, path: string) => path !== '/' && new RegExp(`(?:^|[^\\w/.%-]|://[^/\\s"'<>]+)${escape(path)}(?![\\w/%.-]*[\\w-])`).test(text)
  for (const draft of drafts) {
    const found = prepared.filter(({ name, text }) => (draft.sample && text.includes(draft.sample)) || text.includes(draft.file) || (LIST.test(name) && mentions(text, draft.path)))
    if (!found.length) {
      // A link to a page that is not out yet gives nothing away, but it leads nowhere.
      const linked = prepared.filter(({ name, text }) => name.includes('sql_dump') ? false : mentions(text, draft.path))
      if (linked.length)
        findings.push({ code: 'draft-linked', severity: 'warn', evidence: 'technical', target: draft.path, message: `${linked[0]!.name}${linked.length > 1 ? ` and ${linked.length - 1} more` : ''} link to ${draft.path}, which is not published yet.`, fix: 'Publish the page, or take the link out until then.' })
      continue
    }
    const dump = found.some(f => f.name.includes('sql_dump'))
    findings.push({
      code: 'draft-public',
      severity: 'error',
      evidence: 'technical',
      target: draft.path,
      message: `The unpublished page ${draft.file} can be read in public: ${found.slice(0, 3).map(f => f.name).join(', ')}${found.length > 3 ? ` and ${found.length - 3} more` : ''}.`,
      fix: dump ? 'Nuxt Content publishes every page it knows. Leave drafts out with "exclude" in the collection\'s source.' : 'Leave drafts out where this file is made.',
    })
  }
  // A page can be public and still not meant for lists that invite visitors.
  for (const { name, text } of prepared.filter(f => LIST.test(f.name) && !/sitemap/i.test(f.name))) {
    const listed = hidden.filter(path => mentions(text, path))
    if (listed.length)
      findings.push({ code: 'hidden-page-listed', severity: 'warn', evidence: 'technical', target: name, message: `${name} lists ${listed.length} page(s) marked noindex, for example ${listed[0]}.`, fix: 'Leave them out of the file, or allow them in search.' })
  }
  return findings
}
