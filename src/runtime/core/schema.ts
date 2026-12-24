import type { Finding, PageRecord } from './types'

type Node = Record<string, unknown>

/**
 * Types Google no longer shows as rich results. They are still valid
 * Schema.org and other search engines may read them, so this is never an error.
 */
export const RETIRED_TYPES: Record<string, { since: string, note: string }> = {
  HowTo: { since: '2023', note: 'how-to results' },
  ClaimReview: { since: '2025', note: 'fact-check results' },
  SpecialAnnouncement: { since: '2025', note: 'special announcement results' },
  OccupationAggregationByEmployer: { since: '2025', note: 'estimated salary results' },
  FAQPage: { since: '7 May 2026', note: 'FAQ results' },
}

/** Properties Google requires before a type can appear as a rich result. */
const REQUIRED: Record<string, (string | string[])[]> = {
  BreadcrumbList: ['itemListElement'],
  Event: ['name', 'startDate', 'location'],
  JobPosting: ['title', 'description', 'datePosted', 'hiringOrganization', ['jobLocation', 'applicantLocationRequirements']],
  LocalBusiness: ['name', 'address'],
  Product: ['name', ['offers', 'review', 'aggregateRating']],
  Recipe: ['name', 'image'],
  VideoObject: ['name', 'thumbnailUrl', 'uploadDate'],
}
const ARTICLES = new Set(['Article', 'BlogPosting', 'NewsArticle', 'TechArticle'])
const DATE_KEYS = ['datePublished', 'dateModified', 'uploadDate', 'startDate', 'endDate', 'datePosted']
const URL_KEYS = ['url', 'image', 'logo', 'thumbnailUrl', 'contentUrl', 'embedUrl', 'sameAs', 'mainEntityOfPage']

const list = (value: unknown): unknown[] => value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]
const isNode = (value: unknown): value is Node => !!value && typeof value === 'object' && !Array.isArray(value)
const typesOf = (node: Node) => list(node['@type']).map(t => String(t).replace(/^https?:\/\/schema\.org\//, ''))
const isRef = (node: Node) => typeof node['@id'] === 'string' && Object.keys(node).every(k => k === '@id' || k === '@type')
const filled = (value: unknown) => list(value).some(v => v !== '' && v !== null)

/** Every object in a JSON-LD block, nested ones included. Safe on deep input. */
function collect(root: unknown): Node[] {
  const nodes: Node[] = []
  const queue: unknown[] = [root]
  while (queue.length && nodes.length < 5000) {
    const value = queue.shift()
    if (Array.isArray(value)) {
      queue.push(...value)
    }
    else if (isNode(value)) {
      nodes.push(value)
      queue.push(...Object.values(value).filter(v => typeof v === 'object'))
    }
  }
  return nodes
}

export function checkSchema(pages: PageRecord[], options: { site: string, now?: number }): Finding[] {
  const { site, now = Date.now() } = options
  const origin = new URL(site).origin
  const findings: Finding[] = []
  const add = (severity: Finding['severity'], code: string, target: string, message: string, fix?: string, evidence: Finding['evidence'] = 'google-documented') =>
    findings.push({ severity, code, target, message, fix, evidence })

  const graphs = pages.filter(p => p.status === 200 && !p.redirectedTo).map((page) => {
    const nodes = page.jsonLd.filter(b => b.valid && b.data !== undefined).flatMap(b => collect(b.data))
    const defined = new Map<string, Node[]>()
    for (const node of nodes) {
      if (typeof node['@id'] === 'string' && !isRef(node))
        defined.set(node['@id'], [...defined.get(node['@id']) ?? [], node])
    }
    return { page, nodes, defined }
  })
  const everywhere = new Set(graphs.flatMap(g => [...g.defined.keys()]))
  const retired = new Map<string, string[]>()
  const organisations = new Set<string>()

  for (const { page, nodes, defined } of graphs) {
    const { path } = page
    for (const block of page.jsonLd) {
      if (block.valid && list(block.data).some(d => isNode(d) && !d['@context']))
        add('warn', 'schema-no-context', path, `${path} has structured data without "@context", so it is ignored.`, 'Add "@context": "https://schema.org".')
    }
    const resolve = (value: unknown): Node | undefined => {
      if (!isNode(value))
        return undefined
      // References may form a circle (page <-> article). That is normal, and one
      // step is enough here, so a circle cannot trap this check.
      return isRef(value) ? defined.get(value['@id'] as string)?.[0] ?? value : value
    }

    const missing = new Set<string>()
    for (const node of nodes) {
      if (isRef(node) && !node['@type']) {
        const id = node['@id'] as string
        let own = id.startsWith('#') || id.startsWith('/')
        try {
          own ||= new URL(id).origin === origin
        }
        catch {
          // Blank-node ids such as _:b0 are not addresses.
        }
        if (own && !defined.has(id))
          missing.add(id)
      }
    }
    for (const id of missing) {
      add('warn', 'schema-broken-reference', path, `${path} refers to "${id}", which ${everywhere.has(id) ? 'is described on another page but not on this one' : 'is not described anywhere'}.`, 'Google reads each page on its own, so describe the item on the same page.', 'technical')
    }
    for (const [id, same] of defined) {
      const kinds = new Set(same.map(n => typesOf(n).sort().join('+')))
      if (kinds.size > 1)
        add('warn', 'schema-id-conflict', path, `${path} uses the id "${id}" for different types: ${[...kinds].join(' and ')}.`, undefined, 'technical')
    }

    for (const node of nodes) {
      const types = typesOf(node)
      for (const type of types) {
        if (Object.hasOwn(RETIRED_TYPES, type))
          retired.set(type, [...retired.get(type) ?? [], path])
        if (!Object.hasOwn(REQUIRED, type) || isRef(node))
          continue
        const absent = REQUIRED[type]!.filter(key => !list(key).some(k => filled(node[k as string])))
        if (absent.length)
          add('warn', 'schema-required', path, `${path} has ${type} markup without ${absent.map(k => list(k).join(' or ')).join(', ')}, so it cannot be a rich result.`)
      }
      if (types.includes('BreadcrumbList')) {
        const items = list(node.itemListElement).map(resolve)
        items.forEach((item, index) => {
          const last = index === items.length - 1
          const inner = isNode(item?.item) ? resolve(item.item) : undefined
          if (!item || !filled(item.position) || !(filled(item.name) || filled(inner?.name)) || (!last && !filled(item.item)))
            add('warn', 'schema-breadcrumb', path, `${path} has a breadcrumb step (${index + 1}) without a position, name or address.`)
        })
      }
      if (types.some(t => ARTICLES.has(t))) {
        const authors = list(node.author).map(a => typeof a === 'string' ? { name: a } as Node : resolve(a)).filter(isNode)
        if (!authors.length)
          add('warn', 'schema-author-missing', path, `${path} has article markup without an author.`)
        else if (authors.every(a => typesOf(a).some(t => /Organization|Corporation/.test(t))))
          organisations.add(path)
        else if (authors.some(a => typesOf(a).includes('Person') && !filled(a.url) && !filled(a.sameAs)))
          add('info', 'schema-author-link', path, `${path} has an author without a profile address (url or sameAs).`)
      }

      const dates: Record<string, number> = {}
      for (const key of DATE_KEYS) {
        for (const value of list(node[key])) {
          const time = typeof value === 'string' && /^\d{4}-\d{2}(?:-\d{2})?/.test(value) ? Date.parse(value) : Number.NaN
          if (Number.isNaN(time))
            add('warn', 'schema-date', path, `${path} has a ${key} that is not an ISO 8601 date: ${JSON.stringify(value)}.`)
          else
            dates[key] = time
        }
      }
      if (dates.dateModified! < dates.datePublished!)
        add('warn', 'schema-date-order', path, `${path} was changed before it was published, according to its dates.`)
      // One day of slack for time zones.
      if (dates.dateModified! > now + 86_400_000)
        add('warn', 'schema-date-future', path, `${path} has a dateModified in the future.`)
      for (const key of URL_KEYS) {
        for (const value of list(node[key])) {
          if (typeof value === 'string' && value && !/^https?:\/\//i.test(value))
            add('warn', 'schema-relative-url', path, `${path} has a ${key} that is not a full address: "${value.slice(0, 80)}".`)
        }
      }
    }
  }
  if (organisations.size) {
    const [first] = organisations
    add('info', 'schema-author-organisation', first!, `${organisations.size} article(s) name an organisation, not a person, as the author, for example ${first}.`, 'If a person wrote them, name that person and link to their profile.', 'heuristic')
  }
  for (const [type, paths] of retired) {
    const count = new Set(paths).size
    add('info', 'schema-retired', paths[0]!, `${type} is on ${count} page(s). Google stopped showing ${RETIRED_TYPES[type]!.note} (${RETIRED_TYPES[type]!.since}). The markup is harmless and other services may still read it.`)
  }
  return findings
}
