import type { PageRecord } from './types'
import { Parser } from 'htmlparser2'
import { canonicalPath } from './url'

const SKIP_TEXT = new Set(['script', 'style', 'noscript', 'template', 'svg', 'title', 'button', 'select'])
const CHROME = new Set(['nav', 'header', 'footer', 'aside'])
const BLOCK = new Set(['address', 'article', 'blockquote', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'li', 'main', 'ol', 'p', 'pre', 'section', 'table', 'td', 'th', 'tr', 'ul', 'br', ...CHROME])

function schemaTypes(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) {
    node.forEach(n => schemaTypes(n, out))
  }
  else if (node && typeof node === 'object') {
    const { '@type': type, '@graph': graph } = node as Record<string, unknown>
    if (type)
      out.push(...[type].flat().map(String))
    if (graph)
      schemaTypes(graph, out)
  }
  return out
}

const HIDDEN = /font-size\s*:\s*0(?:px|em|rem|%)?\s*(?:;|$|!)|text-indent\s*:\s*-\d{3,}|(?:left|top)\s*:\s*-\d{4,}/i

/** Reads the search-relevant parts of a server-rendered page. */
export function readPage(html: string, page: { url: string, status?: number, headers?: Record<string, string>, redirectedTo?: string }): PageRecord {
  const base = new URL(page.url)
  const record: PageRecord = {
    path: canonicalPath(base.pathname),
    status: page.status ?? 200,
    redirectedTo: page.redirectedTo,
    title: '',
    description: '',
    canonicals: [],
    robots: [],
    h1Count: 0,
    jsonLd: [],
    links: [],
    hreflang: [],
    anchors: [],
    blocks: [],
    images: [],
    load: { blocking: [], frames: [], inlineBytes: 0 },
    pagination: [],
    meta: {},
    lang: '',
    text: '',
    facts: { bytes: new TextEncoder().encode(html).length, ids: [], h1: [], hashes: [], outbound: [], dead: { script: 0, empty: 0 }, unnamed: [], icons: [], times: [], muted: { letters: 0, invalid: [] }, viewport: false, insecure: [], hidden: [] },
  }
  const { facts } = record
  const header = page.headers?.['x-robots-tag']
  if (header)
    record.robots.push(header.toLowerCase())

  const links = new Set<string>()
  let skip = 0
  let svg = 0
  let inTitle = false
  let title: string | undefined
  let json: string | undefined
  const text: string[] = []
  // Blocks outside <main> are kept only when the page has no <main>.
  const outside: PageRecord['blocks'] = []
  const inside: PageRecord['blocks'] = []
  const open: string[] = []
  let current = ''
  let seen = 0
  let head = false
  let inline = false
  let main = 0
  let chrome = 0
  let sawMain = false
  let anchor: (PageRecord['anchors'][number] & { main: boolean }) | undefined
  const anchors: NonNullable<typeof anchor>[] = []
  // Every open element, with what it switches on for the text inside it.
  const tree: { muted: boolean, hidden: boolean }[] = []
  const labelled = new Set<NonNullable<typeof anchor>>()
  let external: PageRecord['facts']['outbound'][number] | undefined
  let muted = 0
  let hidden = 0
  let heading: string | undefined
  let hiddenText = ''
  const flush = () => {
    const value = current.replace(/\s+/g, ' ').trim()
    current = ''
    if (value && main)
      seen += value.length
    if (value && !chrome)
      (main ? inside : outside).push({ tag: open.at(-1) ?? 'div', text: value })
  }
  const parser = new Parser({
    onopentag(name, attrs) {
      const quiet = 'data-nosnippet' in attrs
      if (quiet && !['span', 'div', 'section'].includes(name))
        facts.muted.invalid.push(name)
      const mark = { muted: quiet && ['span', 'div', 'section'].includes(name), hidden: HIDDEN.test(attrs.style ?? '') }
      tree.push(mark)
      muted += Number(mark.muted)
      hidden += Number(mark.hidden)
      if (attrs.id)
        facts.ids.push(attrs.id)
      if (name === 'time' && attrs.datetime)
        facts.times.push(attrs.datetime.trim())
      const file = ['img', 'script', 'iframe', 'video', 'audio', 'source', 'embed'].includes(name) ? attrs.src : name === 'link' && /\b(?:stylesheet|icon|preload)\b/i.test(attrs.rel ?? '') ? attrs.href : undefined
      if (file && /^http:\/\//i.test(file) && base.protocol === 'https:')
        facts.insecure.push(file)
      if (name === 'svg')
        svg++
      if (BLOCK.has(name)) {
        flush()
        text.push(' ')
        if (name !== 'br' && name !== 'hr')
          open.push(name)
        if (name === 'main') {
          main++
          sawMain = true
        }
        // An article's own <header> holds its title, so it still counts as content.
        if (CHROME.has(name) && !(name === 'header' && (main || open.includes('article'))))
          chrome++
      }
      if (SKIP_TEXT.has(name))
        skip++
      if (name === 'head')
        head = true
      if (name === 'html')
        record.lang = (attrs.lang ?? '').toLowerCase()
      if (name === 'img') {
        record.images.push({ src: attrs.src ?? '', alt: attrs.alt, nopin: 'data-pin-nopin' in attrs || 'nopin' in attrs, lazy: attrs.loading?.toLowerCase() === 'lazy', sized: !!(attrs.width && attrs.height) || /\b(?:aspect-ratio|height)\s*:/i.test(attrs.style ?? ''), ...(main ? { after: seen + current.trim().length } : {}) })
        if (attrs.src?.startsWith('data:'))
          record.load.inlineBytes += attrs.src.length
        if (anchor && attrs.alt)
          anchor.text += ` ${attrs.alt}`
      }
      if (name === 'title' && !svg && title === undefined) {
        inTitle = true
        title = ''
      }
      else if (name === 'h1') {
        record.h1Count++
        heading = ''
      }
      else if (name === 'meta') {
        const key = attrs.name?.toLowerCase()
        if (key === 'description' && !record.description)
          record.description = (attrs.content ?? '').trim()
        else if (key === 'robots' || key === 'googlebot')
          record.robots.push((attrs.content ?? '').toLowerCase())
        if (key === 'viewport')
          facts.viewport = true
        if (attrs['http-equiv']?.toLowerCase() === 'refresh')
          facts.refresh = /url\s*=\s*['"]?([^'"]+)/i.exec(attrs.content ?? '')?.[1]?.trim() ?? facts.refresh
        const name = (attrs.property ?? attrs.name ?? '').toLowerCase()
        if (/^(?:og:|article:|pinterest$|pinterest-rich-pin$|p:domain_verify$)/.test(name) && !(name in record.meta))
          record.meta[name] = (attrs.content ?? '').trim()
      }
      else if (name === 'link') {
        const rel = attrs.rel?.toLowerCase().split(/\s+/) ?? []
        if (rel.includes('canonical') && attrs.href)
          record.canonicals.push(attrs.href)
        if (attrs.href && rel.some(r => r === 'icon' || r.startsWith('apple-touch-icon')))
          facts.icons.push({ href: attrs.href, type: (attrs.type ?? '').toLowerCase(), sizes: attrs.sizes ?? '' })
        if (rel.includes('alternate') && attrs.hreflang && attrs.href)
          record.hreflang.push({ lang: attrs.hreflang.toLowerCase(), href: attrs.href })
      }
      else if (name === 'a' && !attrs.href?.trim()) {
        // A named place on the page is not a link.
        if (attrs.name)
          facts.ids.push(attrs.name)
        else if (!attrs.id && attrs['aria-disabled'] !== 'true' && attrs['aria-current'] === undefined)
          facts.dead.empty++
      }
      else if (name === 'a' && attrs.href) {
        if (attrs.name)
          facts.ids.push(attrs.name)
        try {
          const url = new URL(attrs.href, base)
          if (url.protocol === 'javascript:')
            facts.dead.script++
          if (/^https?:$/.test(url.protocol) && url.origin !== base.origin) {
            external = { url: url.href, rel: (attrs.rel ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean), text: '' }
            facts.outbound.push(external)
          }
          // Cloudflare rewrites mail addresses to links under /cdn-cgi/, which only its script can open.
          if (url.origin === base.origin && !url.pathname.startsWith('/cdn-cgi/')) {
            if (url.hash.length > 1)
              facts.hashes.push({ path: canonicalPath(url.pathname), hash: url.hash.slice(1) })
            if (/[?&](?:page|p)=\d+(?:&|$)/i.test(url.search))
              record.pagination.push(url.pathname + url.search)
            const path = canonicalPath(url.pathname)
            links.add(path)
            anchor = { path, text: '', nofollow: /\bnofollow\b/i.test(attrs.rel ?? ''), content: !chrome, main: !!main, ...(/\bsponsored\b/i.test(attrs.rel ?? '') ? { sponsored: true } : {}) }
            anchors.push(anchor)
            if (attrs.title?.trim() || attrs['aria-label']?.trim() || attrs['aria-labelledby'])
              labelled.add(anchor)
          }
        }
        catch {
          // Not a usable address, so not a link to follow.
        }
      }
      else if (name === 'script' && attrs.type?.toLowerCase() === 'application/ld+json') {
        json = ''
      }
      if (name === 'iframe' && attrs.loading?.toLowerCase() !== 'lazy')
        record.load.frames.push(attrs.src ?? '')
      if (name === 'script' || name === 'style')
        inline = !attrs.src
      if (name === 'script' && head && attrs.src && !('async' in attrs) && !('defer' in attrs) && !('nomodule' in attrs) && (!attrs.type || /^(?:text|application)\/javascript$/i.test(attrs.type)))
        record.load.blocking.push(attrs.src)
    },
    ontext(chunk) {
      if (inline)
        record.load.inlineBytes += chunk.length
      if (json !== undefined)
        json += chunk
      else if (inTitle)
        title += chunk
      else if (!skip) {
        text.push(chunk)
        current += chunk
        if (anchor)
          anchor.text += chunk
        if (external)
          external.text += chunk
        if (heading !== undefined)
          heading += chunk
        if (muted && (main || !sawMain))
          facts.muted.letters += chunk.trim().length
        if (hidden)
          hiddenText += chunk
      }
    },
    onclosetag(name) {
      const mark = tree.pop()
      muted -= Number(mark?.muted ?? 0)
      hidden -= Number(mark?.hidden ?? 0)
      if (!hidden && hiddenText) {
        const value = hiddenText.replace(/\s+/g, ' ').trim()
        if (value)
          facts.hidden.push(value)
        hiddenText = ''
      }
      if (name === 'h1' && heading !== undefined) {
        facts.h1.push(heading.replace(/\s+/g, ' ').trim())
        heading = undefined
      }
      if (name === 'head')
        head = false
      if (name === 'script' || name === 'style')
        inline = false
      if (name === 'svg')
        svg--
      if (SKIP_TEXT.has(name))
        skip--
      if (name === 'a') {
        anchor = undefined
        external = undefined
      }
      if (BLOCK.has(name) && name !== 'br' && name !== 'hr') {
        flush()
        text.push(' ')
        const at = open.lastIndexOf(name)
        if (at >= 0) {
          if (CHROME.has(name) && !(name === 'header' && (main || open.includes('article'))))
            chrome--
          open.splice(at, 1)
          if (name === 'main')
            main--
        }
      }
      if (name === 'title')
        inTitle = false
      if (name === 'script' && json !== undefined) {
        try {
          const data: unknown = JSON.parse(json)
          record.jsonLd.push({ valid: true, types: schemaTypes(data), data })
        }
        catch (error) {
          record.jsonLd.push({ valid: false, types: [], error: (error as Error).message })
        }
        json = undefined
      }
    },
  }, { decodeEntities: true })
  parser.end(html)
  record.title = (title ?? '').replace(/\s+/g, ' ').trim()
  record.text = text.join('').replace(/\s+/g, ' ').trim()
  flush()
  record.blocks = sawMain ? inside : outside
  record.anchors = anchors.map(({ main: inMain, ...a }) => ({ ...a, content: a.content && (inMain || !sawMain), text: a.text.replace(/\s+/g, ' ').trim() }))
  facts.unnamed = [...new Set(anchors.filter(a => !a.text.trim() && !labelled.has(a)).map(a => a.path))]
  facts.outbound.forEach(o => o.text = o.text.replace(/\s+/g, ' ').trim())
  record.links = [...links]
  record.pagination = [...new Set(record.pagination)]
  return record
}

/** Page addresses in a sitemap, or the child sitemaps of an index. */
export function readSitemap(xml: string): { index: boolean, locs: string[], dates: Record<string, string> } {
  const locs: string[] = []
  const dates: Record<string, string> = {}
  let index = false
  let depth = ''
  let value: string | undefined
  const parser = new Parser({
    onopentag(name) {
      if (name === 'sitemapindex')
        index = true
      // Skip <image:loc> and <video:...>; only the page address counts.
      if (name === 'url' || name === 'sitemap')
        depth = name
      if ((name === 'loc' || name === 'lastmod') && depth)
        value = ''
    },
    ontext(chunk) {
      if (value !== undefined)
        value += chunk
    },
    onclosetag(name) {
      if (name === 'loc' && value !== undefined) {
        if (value.trim())
          locs.push(value.trim())
        value = undefined
      }
      if (name === 'lastmod' && value !== undefined) {
        const loc = locs.at(-1)
        if (loc && value.trim())
          dates[loc] = value.trim()
        value = undefined
      }
      if (name === depth)
        depth = ''
    },
  }, { xmlMode: true, decodeEntities: true })
  parser.end(xml)
  return { index, locs, dates }
}
