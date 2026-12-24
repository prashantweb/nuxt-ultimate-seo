import type { RedirectRuleInput } from '../runtime/core'
import { Parser } from 'htmlparser2'
import TurndownService from 'turndown'
import { canonicalPath, stripSlash } from '../runtime/core'

interface RawItem { fields: Record<string, string>, meta: Record<string, string>, categories: { domain: string, name: string }[] }

export interface ImportedPost {
  file: string
  path: string
  frontMatter: Record<string, unknown>
  body: string
}
export interface WordPressImport {
  posts: ImportedPost[]
  redirects: RedirectRuleInput[]
  /** One line per thing that needs a person. */
  notes: { post: string, message: string }[]
  counts: { found: number, imported: number, skipped: number, yoast: number, rankMath: number }
}
export interface ImportOptions {
  /** Address folder for posts, for example "articles". */
  postsBase?: string
  pagesBase?: string
  siteName?: string
  separator?: string
}

const SKIP_STATUS = new Set(['trash', 'auto-draft', 'inherit'])

function readExport(xml: string): { items: RawItem[], site: { title: string, url: string }, complete: boolean } {
  const items: RawItem[] = []
  const site = { title: '', url: '' }
  let item: RawItem | undefined
  let meta: { key: string, value: string } | undefined
  let category: { domain: string, name: string } | undefined
  let value = ''
  let complete = false
  let inComment = 0
  // htmlparser2 does not expand custom entities, so an export cannot use them to
  // exhaust memory or read files.
  const parser = new Parser({
    onopentag(name, attrs) {
      value = ''
      if (name === 'item')
        item = { fields: {}, meta: {}, categories: [] }
      else if (name === 'wp:postmeta')
        meta = { key: '', value: '' }
      else if (name === 'wp:comment')
        inComment++
      else if (name === 'category' && item)
        category = { domain: attrs.domain ?? '', name: '' }
    },
    ontext(chunk) {
      value += chunk
    },
    onclosetag(name) {
      if (name === 'rss')
        complete ||= /<\/rss>\s*$/.test(xml.slice(-200))
      if (name === 'wp:comment')
        inComment--
      if (name === 'item' && item) {
        items.push(item)
        item = undefined
      }
      else if (inComment > 0) {
        // Reader comments are not imported.
      }
      else if (name === 'wp:meta_key' && meta) {
        meta.key = value
      }
      else if (name === 'wp:meta_value' && meta) {
        meta.value = value
      }
      else if (name === 'wp:postmeta' && meta && item) {
        item.meta[meta.key] = meta.value
        meta = undefined
      }
      else if (name === 'category' && item && category) {
        item.categories.push({ ...category, name: value.trim() })
      }
      else if (item) {
        item.fields[name] = value
      }
      else if (name === 'title' && !site.title) {
        site.title = value.trim()
      }
      else if (name === 'wp:base_blog_url' || (name === 'link' && !site.url)) {
        site.url = value.trim()
      }
      value = ''
    },
  }, { xmlMode: true, decodeEntities: true })
  parser.write(xml)
  parser.end()
  return { items, site, complete }
}

function markdown(html: string): { text: string, lost: string[] } {
  const lost = new Set<string>()
  const source = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\[\/?([a-z][^\]]*)\]/gi, (all, inner: string) => {
      const name = /^[\w-]+/.exec(inner)![0]
      const rest = inner.slice(name.length)
      // A shortcode has attributes, a closing form, or is a well-known name.
      if (!/=/.test(rest) && !html.includes(`[/${name}]`) && !/^(?:gallery|embed|contact-form-7)$/i.test(name))
        return all
      lost.add(`[${name}] shortcode`)
      return ''
    })
    // The classic editor stores paragraphs as blank lines, not <p>.
  const blocks = /<(?:p|div|h[1-6]|ul|ol|table|blockquote)\b/i.test(source)
    ? source
    : source.split(/\n\s*\n/).map(p => p.trim() ? `<p>${p.trim().replace(/\n/g, '<br>')}</p>` : '').join('')
  const service = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*' })
  service.remove(['script', 'style', 'form', 'input', 'button', 'noscript', 'object', 'embed'] as never)
  service.addRule('table', { filter: 'table', replacement: (_, node) => {
    const rows = Array.from((node as HTMLElement).querySelectorAll('tr'))
      .map(row => Array.from(row.children).map(cell => (cell.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')))
    if (!rows.length)
      return ''
    const width = Math.max(...rows.map(r => r.length))
    const line = (cells: string[]) => `| ${Array.from({ length: width }, (_x, i) => cells[i] ?? '').join(' | ')} |`
    return `\n\n${line(rows[0]!)}\n|${' --- |'.repeat(width)}\n${rows.slice(1).map(line).join('\n')}\n\n`
  } })
  service.addRule('iframe', { filter: 'iframe', replacement: (_, node) => {
    const src = (node as HTMLElement).getAttribute('src') ?? ''
    lost.add(`embedded frame (${src.slice(0, 80)})`)
    return /^https?:\/\//i.test(src) ? `\n\n[Embedded content](${src.replace(/[()\s]/g, encodeURIComponent)})\n\n` : ''
  } })
  service.addRule('link', { filter: node => node.nodeName === 'A' && /^\s*(?:javascript|data|vbscript):/i.test(node.getAttribute('href') ?? ''), replacement: content => content })
  let text = service.turndown(blocks)
  // Nuxt Content runs {{ }} as code and reads ::name as a component.
  text = text.replace(/\{\{/g, '{&#123;').replace(/^(\s*)(:{2,})(?=\S)/gm, (_, space: string, colons: string) => `${space}${'&#58;'.repeat(colons.length)}`)
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), lost: [...lost] }
}

/** Fills in Yoast (%%title%%) and Rank Math (%title%) placeholders. */
function template(value: string | undefined, vars: Record<string, string>): { text?: string, unknown: string[] } {
  if (!value?.trim())
    return { unknown: [] }
  const unknown: string[] = []
  const text = value.replace(/%%?([a-z_]+)(?:\([^)]*\))?%%?/gi, (all, name: string) => {
    const key = name.toLowerCase()
    if (Object.hasOwn(vars, key))
      return vars[key]!
    if (/^%%.*%%$|^%[a-z_]+%$/i.test(all)) {
      unknown.push(all)
      return ''
    }
    return all
  }).replace(/\s+/g, ' ').replace(/^[\s|–—-]+|[\s|–—-]+$/g, '').trim()
  return { text: text || undefined, unknown }
}

/** Strings inside a serialized PHP array. The value is never unserialized. */
const phpStrings = (value = '') => [...value.matchAll(/s:\d+:"([^"]*)"/g)].map(m => m[1]!)

function slugify(value: string): string {
  let text = value
  try {
    text = decodeURIComponent(value)
  }
  catch {
    // Not percent-encoded after all.
  }
  return text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 120)
}

export function importWordPress(xml: string, options: ImportOptions = {}): WordPressImport {
  const { postsBase = 'articles', pagesBase = '', separator = '|' } = options
  const { items, site, complete } = readExport(xml)
  const result: WordPressImport = { posts: [], redirects: [], notes: [], counts: { found: 0, imported: 0, skipped: 0, yoast: 0, rankMath: 0 } }
  const note = (post: string, message: string) => result.notes.push({ post, message })
  if (!complete)
    note('file', 'The export looks cut off: its last line is missing. Export it again before relying on this.')
  const siteName = options.siteName ?? site.title
  const taken = new Set<string>()

  for (const { fields, meta, categories } of items) {
    const type = fields['wp:post_type'] ?? 'post'
    if (type !== 'post' && type !== 'page')
      continue
    result.counts.found++
    const title = (fields.title ?? '').trim()
    const id = fields['wp:post_id'] ?? ''
    const label = title || `#${id}`
    const status = fields['wp:status'] ?? 'publish'
    if (SKIP_STATUS.has(status) || fields['wp:post_password']) {
      result.counts.skipped++
      if (fields['wp:post_password'])
        note(label, 'Skipped: it is password protected.')
      continue
    }
    const slug = slugify(fields['wp:post_name'] || title) || `post-${id}`
    const base = (type === 'post' ? postsBase : pagesBase).split('/').map(slugify).filter(Boolean).join('/')
    let file = [base, slug].filter(Boolean).join('/')
    if (taken.has(file)) {
      file = `${file}-${id || taken.size}`
      note(label, `Another post uses the same address, so this one became /${file}.`)
    }
    taken.add(file)
    const path = canonicalPath(`/${file}`)

    const category = categories.filter(c => c.domain === 'category').map(c => c.name)
    const vars = { title, sitename: siteName, site_title: siteName, sep: separator, page: '', excerpt: (fields['excerpt:encoded'] ?? '').replace(/<[^>]+>/g, '').trim(), category: category[0] ?? '', primary_category: category[0] ?? '', currentyear: String(new Date().getUTCFullYear()) }
    const yoast = Object.keys(meta).some(k => k.startsWith('_yoast_wpseo_'))
    const rank = Object.keys(meta).some(k => k.startsWith('rank_math_'))
    result.counts.yoast += Number(yoast)
    result.counts.rankMath += Number(rank)
    if (yoast && rank)
      note(label, 'It has both Yoast and Rank Math data. Rank Math was used first.')
    const pick = (rankKey: string, yoastKey: string) => meta[`rank_math_${rankKey}`] || meta[`_yoast_wpseo_${yoastKey}`]
    const fill = (value?: string) => {
      const { text, unknown } = template(value, vars)
      if (unknown.length)
        note(label, `Removed placeholders with no equivalent: ${unknown.join(', ')}.`)
      return text
    }
    const phrases = [
      ...(meta.rank_math_focus_keyword ?? '').split(','),
      ...(meta.rank_math_focus_keyword ? [] : [meta._yoast_wpseo_focuskw ?? '']),
    ]
    if (!meta.rank_math_focus_keyword && meta._yoast_wpseo_focuskeywords) {
      try {
        phrases.push(...(JSON.parse(meta._yoast_wpseo_focuskeywords) as { keyword?: string }[]).map(k => k.keyword ?? ''))
      }
      catch {
        note(label, 'Its extra Yoast keyphrases could not be read.')
      }
    }
    const rankRobots = phpStrings(meta.rank_math_robots)
    const robots = [
      ...(rankRobots.includes('noindex') || meta['_yoast_wpseo_meta-robots-noindex'] === '1' ? ['noindex'] : []),
      ...(rankRobots.includes('nofollow') || meta['_yoast_wpseo_meta-robots-nofollow'] === '1' ? ['nofollow'] : []),
    ]
    if (Object.keys(meta).some(k => k.startsWith('rank_math_schema_')))
      note(label, 'Its custom Rank Math schema was not imported. Rebuild it with @nuxtjs/seo.')
    const canonical = pick('canonical_url', 'canonical')
    const date = (value?: string) => value && !value.startsWith('0000') ? `${value.trim().replace(' ', 'T')}Z` : undefined
    const description = fill(pick('description', 'metadesc')) ?? (vars.excerpt || undefined)
    const { text, lost } = markdown(fields['content:encoded'] ?? '')
    if (lost.length)
      note(label, `Needs a manual replacement: ${lost.join(', ')}.`)
    const internalImages = text.match(/!\[[^\]]*\]\([^)]*\/wp-content\/uploads\//g)?.length
    if (internalImages)
      note(label, `${internalImages} image(s) still load from the old site.`)

    const seoTitle = fill(pick('title', 'title'))
    const front: Record<string, unknown> = {
      title,
      description,
      seoId: `wp-${id || slug}`,
      date: date(fields['wp:post_date_gmt']),
      updated: date(fields['wp:post_modified_gmt']),
      draft: status !== 'publish' || undefined,
      seo: seoTitle && seoTitle !== title ? { title: seoTitle } : undefined,
      canonical: canonical || undefined,
      robots: robots.length ? robots.join(', ') : undefined,
      ogTitle: fill(pick('facebook_title', 'opengraph-title')),
      ogDescription: fill(pick('facebook_description', 'opengraph-description')),
      ogImage: pick('facebook_image', 'opengraph-image') || undefined,
      keyphrases: [...new Set(phrases.map(p => p.trim()).filter(Boolean))],
      cornerstone: meta.rank_math_pillar_content === 'on' || meta._yoast_wpseo_is_cornerstone === '1' || undefined,
      categories: category,
      tags: categories.filter(c => c.domain === 'post_tag').map(c => c.name),
    }
    const kept = Object.fromEntries(Object.entries(front).filter(([, value]) => value !== undefined && !(Array.isArray(value) && !value.length)))
    result.posts.push({ file: `${file}.md`, path, frontMatter: kept, body: text })
    result.counts.imported++

    if (status === 'publish') {
      try {
        const old = new URL(fields.link ?? '')
        const from = stripSlash(canonicalPath(old.pathname))
        if (old.search)
          note(label, `Its old address uses a query string (${old.search}), which redirect rules cannot match.`)
        else if (from !== path && from !== '/')
          result.redirects.push({ from, to: path, status: 301 })
      }
      catch {
        note(label, 'Its old address could not be read, so it has no redirect.')
      }
    }
  }
  if (!result.counts.found)
    note('file', 'No posts or pages were found. Use Tools > Export in WordPress and choose "All content".')
  return result
}

/** JSON strings are valid YAML, so quoting is always safe. */
export function toMarkdownFile({ frontMatter, body }: ImportedPost): string {
  const lines = Object.entries(frontMatter).map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
  return `---\n${lines.join('\n')}\n---\n\n${body}\n`
}
