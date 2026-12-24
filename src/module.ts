import type { NuxtPage } from '@nuxt/schema'
import type { AutoLinkRule, Finding, MiniNode, PageHints, PathMap, PinFields, PinImageFact, PinLedger, PinSource, RedirectRuleInput, RedirectStatus, TrailingSlash, Utm } from './runtime/core'
import type { ManifestEntry, UrlManifest } from './runtime/core/manifest'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { addComponent, addDevServerHandler, addServerHandler, addServerPlugin, createResolver, defineNuxtModule, resolvePath, useLogger } from '@nuxt/kit'
import { dirname, isAbsolute, join, relative, resolve as resolveFrom } from 'pathe'
import { version } from '../package.json'
import { createPanelHandler, PANEL } from './devtools/panel'
import { canonicalPath, checkAutoLinkRules, checkPins, compareRedirectOwners, compileRedirects, createAutoLinker, createManifest, createMatcher, diffManifests, formatFindings, guardCrawlers, hostsOf, importRedirectsCsv, mapContentPath, mergeMoves, pageMatches, PIN_FIELDS, pinImagePath, pinKey, planFeeds, readImage, readPin, readVerifyCode, sortFindings, stripSlash, toCloudflareRedirects, withBasePath } from './runtime/core'

interface Settings {
  enabled: boolean
  redirects: {
    rules: RedirectRuleInput[]
    /** CSV file with more rules: a Yoast or Rank Math export, or from,to,status. */
    csv?: string
    allowedHosts: string[]
    /** Let Cloudflare answer the rules it supports before the Worker starts. */
    cloudflare: boolean
  }
  /** Which form of a URL is the real one. The other form gets a 301. */
  trailingSlash: TrailingSlash
  notFound: {
    enabled: boolean
    maxEntries: number
    sampleRate: number
    /** Nitro storage mount to save to. Without it the log lives in memory only. */
    storage: string
    flushSeconds: number
    /** Addresses to leave out, by how they start. Pages often call their own API, which is not a broken link. */
    ignore: string[]
  }
  crawlerGuard: { enabled: boolean, paths: string[] }
  manifest: {
    enabled: boolean
    /** Commit this file. It is the record of the URLs that are live. */
    file: string
    /** Redirect documents that moved since the file was last updated. */
    autoRedirect: boolean
    /** Real addresses of content files, when they differ: `{ '/pages/**': '/**' }`. `false` leaves files out. */
    paths: PathMap
  }
  /** Turns chosen words into links while Nuxt Content builds. Off by default. */
  autoLink: {
    enabled: boolean
    rules: AutoLinkRule[]
    maxPerPage: number
  }
  /** Checks, board feeds and upload files for a blog that lives on Pinterest. Off by default. */
  pinterest: {
    enabled: boolean
    /** Public address, for example `https://example.com`. Read from your site settings when empty. */
    site: string
    /** Names of the front matter fields, when yours differ. */
    fields: Partial<PinFields>
    /** Boards you have. Any other name is reported as a likely typo. */
    boards: string[]
    /** Tags added to links from Pins. `false` leaves links plain. */
    utm: Utm | false
    /** The code, or the whole tag, Pinterest gives you to claim the site. */
    verify: string
    /** Record of Pins already exported. Commit this file. */
    ledger: string
    /** Other addresses that Pins point to. Losing one is reported. */
    pinned: string[]
    feeds: {
      enabled: boolean
      /** First publish date to include, as YYYY-MM-DD, or `all`. Pinterest starts with the oldest item. */
      from: string
      path: string
      /** Also list pages in the feeds of their secondary boards. */
      secondaryBoards: boolean
    }
  }
  /** Your own affiliate hosts or paths, such as `partner.example` or `/go/`. Large networks are known already. */
  affiliateLinks: string[]
  /**
   * A panel for development at `/__ultimate-seo`, and a tab in Nuxt DevTools. Never part of a build.
   * It answers only on this computer, unless set to `network`.
   */
  devtools: boolean | 'network'
  /** Stop the build on errors. */
  failOnError: boolean
}

/** Every setting is optional at every level; the defaults fill the gaps. */
type Loose<T> = T extends unknown[] ? T : T extends object ? { [K in keyof T]?: Loose<T[K]> } : T
export type ModuleOptions = Loose<Settings>

declare module '@nuxt/schema' {
  interface NuxtConfig { ultimateSeo?: ModuleOptions }
  interface NuxtOptions { ultimateSeo?: ModuleOptions }
}

interface SeoFields { seoId?: string, draft?: boolean, published?: boolean, autoLink?: boolean, keyphrases?: string | string[], cornerstone?: boolean }
interface ContentFile extends SeoFields { id: string, path?: string, stem?: string, title?: string, description?: string, body?: { type?: string, value?: MiniNode[] }, meta?: SeoFields }
interface NitroConfigLike { preset?: string, virtual?: Record<string, string | (() => string | Promise<string>)>, externals?: { inline?: unknown[] }, prerender?: { autoSubfolderIndex?: boolean } }
interface RobotsGroup { userAgent?: string | string[], allow?: string | string[], disallow?: string | string[] }
interface StoredEntry extends ManifestEntry, PageHints {
  file: string
  /** The path Nuxt Content gave the file, before `manifest.paths`. */
  contentPath: string
  /** Front matter, kept while Pinterest features are on. */
  front?: Record<string, unknown>
}
interface ContentCollection { name: string, type: string, extendedSchema?: { definitions?: Record<string, { properties?: Record<string, { default?: unknown }> }> } }

const VIRTUAL = '#ultimate-seo/config.mjs'

export default defineNuxtModule<ModuleOptions>({
  meta: { name: 'nuxt-ultimate-seo', configKey: 'ultimateSeo', compatibility: { nuxt: '>=4.6.1' } },
  defaults: {
    enabled: true,
    redirects: { rules: [], allowedHosts: [], cloudflare: true },
    trailingSlash: 'ignore',
    notFound: { enabled: true, maxEntries: 500, sampleRate: 1, storage: '', flushSeconds: 60, ignore: ['/api/'] },
    crawlerGuard: { enabled: true, paths: ['/'] },
    manifest: { enabled: true, file: 'seo-urls.json', autoRedirect: true, paths: {} },
    autoLink: { enabled: false, rules: [], maxPerPage: 3 },
    pinterest: { enabled: false, site: '', fields: {}, boards: [], utm: { source: 'pinterest', medium: 'organic' }, verify: '', ledger: 'pinterest-pins.json', pinned: [], feeds: { enabled: false, from: '', path: '/pinterest', secondaryBoards: false } },
    affiliateLinks: [],
    devtools: true,
    failOnError: true,
  },
  async setup(input, nuxt) {
    const options = input as Settings
    if (!options.enabled || nuxt.options._prepare)
      return
    const logger = useLogger('ultimate-seo')
    const { resolve } = createResolver(import.meta.url)
    const findings: Finding[] = []
    const base = nuxt.options.app.baseURL

    // --- Redirect rules -----------------------------------------------------
    const inputs = [...options.redirects.rules]
    if (options.redirects.csv) {
      const file = await resolvePath(options.redirects.csv, { cwd: nuxt.options.rootDir, extensions: [] })
      if (!existsSync(file))
        throw new Error(`[ultimate-seo] redirects.csv was not found: ${file}`)
      nuxt.options.watch.push(file)
      const { rules, problems } = importRedirectsCsv(await readFile(file, 'utf8'))
      inputs.push(...rules)
      for (const p of problems)
        findings.push({ code: 'csv-row', severity: 'warn', evidence: 'technical', target: `line ${p.line}`, message: `${relative(nuxt.options.rootDir, file)} line ${p.line}: ${p.message}` })
    }

    // Nuxt SEO's own list. Both would answer the same address, so say where they meet.
    const theirs: RedirectRuleInput[] = Object.entries((nuxt.options as unknown as { seo?: { redirects?: Record<string, { to?: string, statusCode?: number }> } }).seo?.redirects ?? {})
      .map(([from, rule]) => ({ from, to: rule.to, status: (rule.to ? rule.statusCode ?? 301 : 410) as RedirectStatus }))
    findings.push(...compareRedirectOwners(inputs, theirs, options.redirects.allowedHosts))
    const elsewhere = createMatcher(compileRedirects(theirs, { allowedHosts: hostsOf(theirs) }).rules)

    // --- Auto-linker ----------------------------------------------------------
    if (options.autoLink.enabled) {
      const problems = checkAutoLinkRules(options.autoLink.rules)
      if (problems.length)
        throw new Error(`[ultimate-seo] ${problems.join('\n')}`)
      if (nuxt.options._installedModules?.some(m => m.meta?.name === '@nuxt/content'))
        throw new Error('[ultimate-seo] autoLink needs "nuxt-ultimate-seo" to come before "@nuxt/content" in modules.')
      // Nuxt Content caches parsed pages and includes these settings in the cache
      // key. Without this, changed rules would not reach pages already cached.
      const holder = nuxt.options as unknown as { content?: { build?: { markdown?: Record<string, unknown> } } }
      holder.content ||= {}
      holder.content.build ||= {}
      holder.content.build.markdown ||= {}
      holder.content.build.markdown.ultimateSeoAutoLink = createHash('sha256').update(JSON.stringify([1, options.autoLink])).digest('hex').slice(0, 16)
      const linker = createAutoLinker(options.autoLink.rules, options.autoLink.maxPerPage)
      // @ts-expect-error hook added by @nuxt/content
      nuxt.hook('content:file:afterParse', ({ content, collection }: { content: ContentFile, collection: { type: string } }) => {
        if (collection.type !== 'page' || !content.path || content.body?.type !== 'minimark' || !content.body.value)
          return
        if (content.autoLink === false || content.meta?.autoLink === false)
          return
        const path = mapContentPath(content.path, options.manifest.paths) ?? content.path
        content.body.value = linker.link(content.body.value, path).nodes
      })
    }
    const staticPages = new Set<string>()
    const pagePatterns = new Set<string>()
    // Other modules may still add routes in this hook, such as one set per language.
    // So keep the list and read it when it is needed.
    let routes: NuxtPage[] = []
    nuxt.hook('pages:resolved', (pages) => {
      routes = pages
    })
    const readRoutes = () => {
      staticPages.clear()
      pagePatterns.clear()
      const add = (list: NuxtPage[], parent: string) => list.forEach((page) => {
        const path = page.path.startsWith('/') ? page.path : `${parent}/${page.path}`
        if (!path.includes(':'))
          staticPages.add(stripSlash(canonicalPath(path)))
        pagePatterns.add(path)
        add(page.children ?? [], path)
      })
      add(routes, '')
    }

    // --- Pinterest settings -----------------------------------------------------
    const pin = options.pinterest
    const pinFields: PinFields = { ...PIN_FIELDS, ...pin.fields }
    let pinSite = pin.enabled ? publicSite(pin.site, nuxt.options) : ''
    const feedPath = stripSlash(canonicalPath(pin.feeds.path))
    const ledgerFile = join(nuxt.options.rootDir, pin.ledger)
    let ledger: PinLedger | undefined
    let pins: PinSource[] = []
    let feeds: ReturnType<typeof planFeeds> = []
    if (pin.enabled) {
      if (!options.manifest.enabled)
        throw new Error('[ultimate-seo] pinterest needs ultimateSeo.manifest.enabled, which reads your content files.')
      if (pin.feeds.enabled && pin.feeds.from !== 'all' && !/^\d{4}-\d{2}-\d{2}$/.test(pin.feeds.from))
        throw new Error('[ultimate-seo] Set pinterest.feeds.from to the first publish date to include, for example "2026-12-24". Pinterest works through a new feed from the oldest item, so "all" can flood a board.')
      ledger = await readJson<PinLedger>(ledgerFile)
      if (ledger && (ledger.version !== 1 || !Array.isArray(ledger.pins)))
        throw new Error(`[ultimate-seo] ${pin.ledger} is not a Pin record.`)
      pinSite = `${pinSite}${stripSlash(base) === '/' ? '' : stripSlash(base)}`
      if (pin.verify)
        (nuxt.options.app.head.meta ||= []).push({ name: 'p:domain_verify', content: readVerifyCode(pin.verify) })
      addComponent({ name: 'PinSaveLink', filePath: resolve('./runtime/components/PinSaveLink.vue') })
      if (pin.feeds.enabled)
        addServerHandler({ route: `${feedPath}/:file`, method: 'get', handler: resolve('./runtime/server/routes/pinterest.get') })
    }

    // --- URL manifest from Nuxt Content ---------------------------------------
    const documents = new Map<string, StoredEntry>()
    const collections = new Set<string>()
    const unnamed = new Map<string, Finding>()
    const manifestFile = join(nuxt.options.rootDir, options.manifest.file)
    const cacheFile = join(nuxt.options.rootDir, '.data/ultimate-seo/documents.json')
    let previous: UrlManifest | undefined
    let incomplete = false
    if (options.manifest.enabled) {
      previous = await readJson<UrlManifest>(manifestFile)
      if (previous && (previous.version !== 1 || !Array.isArray(previous.entries)))
        throw new Error(`[ultimate-seo] ${options.manifest.file} is not a URL manifest.`)
      // Nuxt Content skips this hook for files it has cached, so what it reported
      // in earlier builds is kept here and topped up.
      const cached = await readJson<StoredEntry[]>(cacheFile)
      for (const entry of cached ?? []) {
        const path = mapContentPath(entry.contentPath ?? entry.path, options.manifest.paths)
        const file = findStored(entry.file, nuxt.options.rootDir)
        if (path && file)
          documents.set(entry.id, { ...entry, file, contentPath: entry.contentPath ?? entry.path, path })
      }
      // Cached pages do not say which collection they belong to, so keep the names too.
      const known = await readJson<{ collections?: string[] }>(join(dirname(cacheFile), 'site.json'))
      known?.collections?.forEach(name => collections.add(name))
      incomplete = !cached && existsSync(join(nuxt.options.rootDir, '.data/content/contents.sqlite'))
      // @ts-expect-error hook added by @nuxt/content
      nuxt.hook('content:file:afterParse', ({ file, content, collection }: { file: { path?: string }, content: ContentFile, collection: ContentCollection }) => {
        collections.add(collection.name)
        if (collection.type !== 'page' || !content.path || !file.path)
          return
        const source = resolveFrom(file.path)
        for (const [id, entry] of documents) {
          if (entry.file === source)
            documents.delete(id)
        }
        const draft = content.draft ?? content.meta?.draft ?? schemaDefault(collection, 'draft')
        const published = content.published ?? content.meta?.published ?? schemaDefault(collection, 'published')
        const path = mapContentPath(content.path, options.manifest.paths)
        if (draft === true || published === false || !path)
          return
        const seoId = content.seoId ?? content.meta?.seoId
        const keyphrases = [content.keyphrases ?? content.meta?.keyphrases ?? []].flat().map(String).filter(Boolean)
        const cornerstone = (content.cornerstone ?? content.meta?.cornerstone) === true
        const id = String(seoId ?? content.id)
        // Nuxt Content drops letters it cannot write in ASCII, which can leave no name at all.
        const parts = (content.stem ?? '').split('/').map(part => part.replace(/^\d+\./, ''))
        const name = parts.pop() ?? ''
        if (/\P{ASCII}/u.test(name) && content.path === `/${parts.join('/').toLowerCase()}`)
          unnamed.set(file.path, { code: 'content-name-lost', severity: 'warn', evidence: 'technical', target: content.path, message: `Nuxt Content cannot use the file name "${name}" in an address, so the page got ${content.path}.`, fix: 'Add "path" to its front matter, for example path: /guides/attar, or use Latin letters in the file name.' })
        else
          unnamed.delete(file.path)
        const twin = documents.get(id)
        // Keep both when two files claim one id, so the check can report it.
        documents.set(twin ? `${id}\u0000${source}` : id, { id, path, contentPath: content.path, title: content.title, ...(seoId ? { stable: true } : {}), ...(keyphrases.length ? { keyphrases } : {}), ...(cornerstone ? { cornerstone } : {}), ...(pin.enabled ? { front: frontMatter(content) } : {}), file: source })
      })
    }

    // --- Runtime config module, filled in just before Nitro bundles it ---------
    let moved: RedirectRuleInput[] = options.manifest.autoRedirect ? previous?.redirects ?? [] : []
    let compiled = compileRedirects([...inputs, ...moved], { allowedHosts: options.redirects.allowedHosts })
    let next: UrlManifest | undefined
    const finish = (quiet = false) => {
      readRoutes()
      const all: Finding[] = [...findings, ...unnamed.values()]
      // A rule written by hand beats one worked out from the manifest.
      const manual = new Set(compileRedirects(inputs, { allowedHosts: options.redirects.allowedHosts }).rules.filter(r => r.match === 'exact').map(r => r.from))
      const answered = (path?: string) => path !== undefined && (manual.has(stripSlash(canonicalPath(path))) || !!elsewhere.match(path))
      if (options.manifest.enabled && documents.size && !incomplete) {
        // Content without a matching page is data for other pages, not an address.
        const shown = [...documents.values()].filter(d => !pagePatterns.size || [...pagePatterns].some(p => pageMatches(p, d.path)))
        const hiddenFiles = [...documents.values()].filter(d => !shown.includes(d))
        if (hiddenFiles.length)
          all.push({ code: 'content-without-page', severity: 'warn', evidence: 'technical', target: hiddenFiles[0]!.path, message: `${hiddenFiles.length} content file(s) have no page at the address Nuxt Content gives them, for example ${hiddenFiles[0]!.path}. They were left out of ${options.manifest.file}.`, fix: 'If they are shown elsewhere, say where in ultimateSeo.manifest.paths, for example { "/pages/**": "/**" }. Use false to silence this.' })
        const entries = shown.map(({ file: _file, contentPath: _contentPath, keyphrases: _phrases, cornerstone: _cornerstone, front: _front, ...entry }) => entry as ManifestEntry)
        if (pin.enabled) {
          pins = shown.map(d => readPin({ ...d, description: String(d.front?.description ?? ''), front: d.front ?? {} }, { site: pinSite, utm: pin.utm, slash: options.trailingSlash === 'add', fields: pinFields }))
          feeds = pin.feeds.enabled ? planFeeds(pins, { from: pin.feeds.from, secondaryBoards: pin.feeds.secondaryBoards, boards: pin.boards, done: new Set(ledger?.pins.map(p => p.key)) }) : []
          const pinned = new Set([...ledger?.pins.map(p => p.path) ?? [], ...pin.pinned.map(p => stripSlash(canonicalPath(p))), ...feeds.flatMap(f => f.pins.map(p => p.path))])
          for (const entry of entries) {
            if (pinned.has(stripSlash(canonicalPath(entry.path))))
              entry.pinned = true
          }
        }
        const diff = diffManifests(previous, createManifest(entries))
        all.push(...diff.findings.filter(f => f.code.endsWith('collision') || !answered(f.target)))
        if (options.manifest.autoRedirect) {
          moved = mergeMoves(previous?.redirects ?? [], diff.redirects, entries)
          if (diff.redirects.length && !quiet)
            logger.info(`Redirecting ${diff.redirects.length} page(s) that moved:\n${diff.redirects.map(r => `  ${r.from} -> ${r.to}`).join('\n')}`)
        }
        next = createManifest(entries, moved)
        if (pin.enabled) {
          if (shown.some(d => !d.front))
            all.push({ code: 'pin-cache', severity: 'warn', evidence: 'technical', target: '.data/content', message: 'Some pages were cached before Pinterest features were switched on, so their Pin details are missing. Delete .data/content once and build again.' })
          else {
            const lost = lostPins(next, new Set(all.filter(f => f.code === 'pinned-url-removed').map(f => f.target ?? '')))
            const weaker = all.filter(f => f.code === 'url-removed' && lost.some(l => l.target === f.target))
            weaker.forEach(f => all.splice(all.indexOf(f), 1))
            all.push(...lost)
          }
        }
        if (options.autoLink.enabled) {
          const known = new Set([...staticPages, ...next.entries.map(e => e.path)])
          for (const { to } of options.autoLink.rules) {
            if (!known.has(stripSlash(canonicalPath(to.split(/[?#]/, 1)[0]!))))
              all.push({ code: 'autolink-target', severity: 'warn', evidence: 'technical', target: to, message: `Auto-links point to ${to}, which was not found among your pages.` })
          }
        }
      }
      moved = moved.filter(r => !answered(r.from))
      compiled = compileRedirects([...inputs, ...moved], {
        allowedHosts: options.redirects.allowedHosts,
        knownPaths: [...staticPages, ...next?.entries.map(e => e.path) ?? []],
      })
      all.push(...compiled.findings)
      if (incomplete && !nuxt.options.dev && !quiet)
        logger.warn('The URL manifest was skipped: Nuxt Content has cached pages this module has not seen. Delete .data/content once and build again.')
      return all
    }

    /** Addresses Pins point to that no longer lead anywhere. */
    const lostPins = (manifest: UrlManifest, reported: Set<string>): Finding[] => {
      const matcher = createMatcher(compileRedirects([...inputs, ...moved], { allowedHosts: options.redirects.allowedHosts }).rules)
      const here = new Set([...staticPages, ...manifest.entries.map(e => e.path)])
      const exported = new Set(ledger?.pins.map(p => p.path))
      return [...new Set([...exported, ...pin.pinned.map(p => stripSlash(canonicalPath(p)))])]
        .filter(path => !here.has(path) && !reported.has(path) && !matcher.match(path)?.location)
        .map(path => ({ code: 'pinned-url-removed', severity: exported.has(path) ? 'error' as const : 'warn' as const, evidence: 'technical' as const, target: path, message: `Pins point to ${path}, but no page or redirect was found there.`, fix: `Add a redirect from ${path} to the closest page.` }))
    }

    /** Reads the Pin images that are in a public folder. */
    const pinImages = async () => {
      const facts = new Map<string, PinImageFact>()
      const folders = nuxt.options._layers.map(publicFolder)
      for (const image of new Set(pins.flatMap(p => [...p.main ? [p.main] : [], ...p.variants]).map(d => d.image).filter(Boolean))) {
        const path = pinImagePath(image, pinSite)
        if (path === undefined)
          continue
        const file = folders.map(f => join(f, path)).find(f => existsSync(f) && statSync(f).isFile())
        if (!file) {
          facts.set(image, { type: 'unknown', found: false })
          continue
        }
        const bytes = await readFile(file)
        facts.set(image, { ...readImage(bytes), found: true, bytes: bytes.length, hash: createHash('sha256').update(bytes).digest('hex') })
      }
      return facts
    }

    const devKey = nuxt.options.dev && options.devtools ? randomUUID() : ''
    const alias = resolve('./runtime')
    nuxt.options.build.transpile.push(alias)
    nuxt.hook('nitro:config', (nitroConfig) => {
      const config = nitroConfig as unknown as NitroConfigLike
      config.virtual ||= {}
      config.virtual[VIRTUAL] = () => [
        `export const base = ${JSON.stringify(base)}`,
        `export const rules = ${JSON.stringify(compiled.rules)}`,
        `export const trailingSlash = ${JSON.stringify(options.trailingSlash)}`,
        `export const notFound = ${JSON.stringify(options.notFound)}`,
        `export const devKey = ${JSON.stringify(devKey)}`,
        `export const pinterest = ${JSON.stringify({ site: pinSite, name: siteName(nuxt.options) || new URL(pinSite || 'https://site.invalid').hostname, path: feedPath, feeds })}`,
      ].join('\n')
      // Cloudflare serves about/index.html at /about/ and sends /about there with a
      // 307. Writing about.html instead makes /about the real address.
      const preset = config.preset || process.env.NITRO_PRESET || process.env.SERVER_PRESET || (process.env.WORKERS_CI || process.env.CF_PAGES ? 'cloudflare' : '')
      if (options.trailingSlash === 'strip' && isCloudflare(preset)) {
        config.prerender ||= {}
        config.prerender.autoSubfolderIndex ??= false
      }
      config.externals ||= {}
      config.externals.inline ||= []
      config.externals.inline.push(resolve('.'))
    })

    addServerHandler({ middleware: true, handler: resolve('./runtime/server/middleware/redirects') })
    if (options.notFound.enabled) {
      nuxt.options.runtimeConfig.ultimateSeo = { token: '', ...nuxt.options.runtimeConfig.ultimateSeo as object }
      addServerPlugin(resolve('./runtime/server/plugins/not-found'))
      addServerHandler({ route: '/_seo/404', method: 'get', handler: resolve('./runtime/server/routes/not-found.get') })
    }

    // --- Crawler guard ------------------------------------------------------
    const guard = (text: string, source: string) => {
      const found = guardCrawlers(text, options.crawlerGuard.paths.map(p => withBasePath(canonicalPath(p), base)), [withBasePath(`${nuxt.options.app.buildAssetsDir.replace(/\/$/, '')}/entry.js`, base)])
      return found.map(f => ({ ...f, message: `${f.message.replace('robots.txt', source)}` }))
    }
    // A staging site that hides itself on purpose is not a mistake.
    const hidden = () => {
      const site = (nuxt.options as { site?: { indexable?: boolean } | false }).site
      return (site && site.indexable === false) || process.env.NUXT_SITE_INDEXABLE === 'false' || ['staging', 'preview', 'test', 'development'].includes(process.env.NUXT_SITE_ENV ?? '')
    }

    // @nuxtjs/robots writes robots.txt while the site runs, so check its rules here.
    let robotsGroups: RobotsGroup[] | undefined
    // @ts-expect-error hook added by @nuxtjs/robots
    nuxt.hook('robots:config', (config: { groups?: RobotsGroup[] }) => {
      robotsGroups = config.groups
    })

    const collect = async (quiet = false) => {
      const all = finish(quiet)
      if (pin.enabled && pins.length) {
        // A typo in a Pin should not keep the whole site from being published.
        all.push(...checkPins(pins, { images: await pinImages(), boards: pin.boards, feeds: pin.feeds.enabled }).map(f => f.severity === 'error' ? { ...f, severity: 'warn' as const } : f))
        if (feeds.length && !quiet)
          logger.info(`Pinterest board feeds:\n${feeds.map(f => `  ${pinSite}${feedPath}/${encodeURIComponent(f.slug)}.xml  ${f.board} (${f.pins.length})`).join('\n')}`)
      }
      if (options.crawlerGuard.enabled && !hidden() && robotsGroups) {
        const list = (value?: string | string[]) => [value ?? []].flat()
        const text = robotsGroups.map(g => [
          ...list(g.userAgent ?? '*').map(a => `User-agent: ${a}`),
          ...list(g.allow).map(p => `Allow: ${p}`),
          ...list(g.disallow).map(p => `Disallow: ${p}`),
        ].join('\n')).join('\n\n')
        all.push(...guard(text, 'The @nuxtjs/robots configuration'))
      }
      else if (options.crawlerGuard.enabled && !hidden()) {
        for (const layer of nuxt.options._layers) {
          const file = join(publicFolder(layer), 'robots.txt')
          if (existsSync(file)) {
            all.push(...guard(await readFile(file, 'utf8'), relative(nuxt.options.rootDir, file)))
            break
          }
        }
      }
      return all
    }
    // Nuxt has listed its pages by now, and nothing slow has been built yet.
    nuxt.hook('build:before', async () => report(await collect()))

    // --- Panel for development --------------------------------------------------
    if (nuxt.options.dev && options.devtools) {
      const handler = createPanelHandler(async () => {
        const found = await collect(true)
        const pinnedPaths = new Set(next?.entries.filter(e => e.pinned).map(e => e.path))
        const done = new Set(ledger?.pins.map(p => p.key))
        return {
          version,
          base,
          findings: sortFindings(found),
          pages: [...documents.values()].map(d => ({ path: d.path, title: d.title ?? '', file: relative(nuxt.options.rootDir, d.file), keyphrases: d.keyphrases ?? [], pinned: pinnedPaths.has(d.path) })).sort((a, b) => a.path < b.path ? -1 : 1),
          rules: compiled.rules,
          notFound: options.notFound.enabled,
          key: devKey,
          ...(pin.enabled ? { pinterest: { site: pinSite, pins, feeds: feeds.map(f => ({ board: f.board, url: `${pinSite}${feedPath}/${encodeURIComponent(f.slug)}.xml`, count: f.pins.length })), published: pins.filter(p => p.main && done.has(pinKey(p.id, p.main))).map(p => p.id) } } : {}),
        }
      }, options.devtools === 'network')
      addDevServerHandler({ route: PANEL, handler })
      // The hook works with DevTools 3 and 4 and is simply never called without them.
      // @ts-expect-error hook added by @nuxt/devtools
      nuxt.hook('devtools:customTabs', (tabs: object[]) => {
        tabs.push({ name: 'nuxt-ultimate-seo', title: 'SEO', icon: 'carbon:search-advanced', category: 'modules', view: { type: 'iframe', src: PANEL } })
      })
    }

    nuxt.hook('nitro:init', (nitro) => {
      // A site made only of files has no server to answer with, so write the feeds out.
      nitro.hooks.hook('prerender:routes', (routes: Set<string>) => {
        if (nitro.options.static)
          feeds.forEach(f => routes.add(`${feedPath}/${encodeURIComponent(f.slug)}.xml`))
      })
      if (options.redirects.cloudflare && isCloudflare(nitro.options.preset) && !nuxt.options.dev) {
        nitro.hooks.hook('compiled', async () => {
          const output = toCloudflareRedirects(compiled.rules, base)
          if (!output.text)
            return
          // Cloudflare reads this file from the root of the asset folder.
          const file = join(assetRoot(nitro.options.output.publicDir, base), '_redirects')
          const own = existsSync(file) ? await readFile(file, 'utf8') : ''
          await mkdir(dirname(file), { recursive: true })
          // Rules the site owner wrote by hand come first and therefore win.
          await writeFile(file, `${own && !own.endsWith('\n') ? `${own}\n` : own}# nuxt-ultimate-seo\n${output.text}`)
          logger.success(`Cloudflare handles ${compiled.rules.length - output.leftover.length} of ${compiled.rules.length} redirect(s); the server handles the rest.`)
        })
      }
      nitro.hooks.hook('compiled', async () => {
        if (nuxt.options.dev)
          return
        const robots = join(nitro.options.output.publicDir, 'robots.txt')
        if (options.crawlerGuard.enabled && !hidden() && existsSync(robots))
          report(guard(await readFile(robots, 'utf8'), 'The built robots.txt'))
        // Written last, so a failed build leaves the previous record in place.
        if (next) {
          // Relative, so the record still fits after the project folder is moved or copied.
          await writeJson(cacheFile, [...documents.values()].map(d => ({ ...d, file: relative(nuxt.options.rootDir, d.file) })))
          await writeJson(join(dirname(cacheFile), 'site.json'), { collections: [...collections].sort(), paths: options.manifest.paths, base, affiliates: options.affiliateLinks })
          if (pin.enabled)
            await writeJson(join(dirname(cacheFile), 'pins.json'), { site: pinSite, boards: pin.boards, ledger: pin.ledger, inFeed: [...new Set(feeds.flatMap(f => f.pins.map(p => p.id)))], pins })
          if (!previous) {
            await writeJson(manifestFile, next)
            logger.success(`Saved ${next.entries.length} URLs to ${options.manifest.file}. Commit this file.`)
          }
          else if (JSON.stringify(previous) !== JSON.stringify(next)) {
            await writeJson(join(dirname(cacheFile), 'pending.json'), { file: options.manifest.file, manifest: next })
            logger.info('URLs changed. Once this build is live, run "npx nuxt-ultimate-seo accept" and commit the result.')
          }
        }
      })
    })

    function report(list: Finding[]) {
      if (!list.length)
        return
      const errors = list.filter(f => f.severity === 'error')
      const text = formatFindings(list)
      if (errors.length && options.failOnError && !nuxt.options.dev)
        throw new Error(`[ultimate-seo] ${errors.length} problem(s) stopped the build. Set ultimateSeo.failOnError to false to build anyway.\n${text}`)
      logger[errors.length ? 'error' : list.some(f => f.severity === 'warn') ? 'warn' : 'info'](text)
    }
  },
})

/** The site's public address: from this module, @nuxtjs/seo settings, or the usual variables. */
function publicSite(own: string, nuxt: unknown): string {
  const { site, runtimeConfig } = nuxt as { site?: { url?: string } | false, runtimeConfig: { public?: { siteUrl?: unknown } } }
  const value = own || process.env.NUXT_SITE_URL || (site && site.url) || process.env.NUXT_PUBLIC_SITE_URL || String(runtimeConfig.public?.siteUrl ?? '')
  if (!value)
    throw new Error('[ultimate-seo] Pinterest needs full addresses. Set ultimateSeo.pinterest.site, for example "https://example.com".')
  const full = /^https?:\/\//i.test(value) ? value : `https://${value}`
  if (!URL.canParse(full))
    throw new Error(`[ultimate-seo] "${value}" is not a site address.`)
  return new URL(full).origin
}

function siteName(nuxt: unknown): string {
  const { site } = nuxt as { site?: { name?: string } | false }
  return process.env.NUXT_SITE_NAME || (site && site.name) || ''
}

function frontMatter(content: ContentFile): Record<string, unknown> {
  const { body: _body, meta, ...rest } = content as ContentFile & { excerpt?: unknown }
  return { ...meta, ...rest, excerpt: undefined }
}

/** Nuxt may already have made this folder a full path. */
const publicFolder = (layer: { cwd: string, config: { rootDir?: string, dir?: { public?: string } } }) => resolveFrom(layer.config.rootDir ?? layer.cwd, layer.config.dir?.public ?? 'public')

const isCloudflare = (preset?: string) => !!preset?.startsWith('cloudflare')

/** A schema may hide pages by default, as in `draft: z.boolean().default(true)`. */
function schemaDefault(collection: ContentCollection, key: string): unknown {
  return Object.values(collection.extendedSchema?.definitions ?? {}).map(d => d.properties?.[key]?.default).find(v => v !== undefined)
}

/** Nitro nests assets under the base URL; Cloudflare control files stay above it. */
function assetRoot(publicDir: string, base: string): string {
  const nested = base.replace(/^\/|\/$/g, '')
  return nested && publicDir.replace(/\/$/, '').endsWith(`/${nested}`) ? publicDir.replace(/\/$/, '').slice(0, -nested.length - 1) : publicDir
}

async function readJson<T>(file: string): Promise<T | undefined> {
  if (!existsSync(file))
    return undefined
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T
  }
  catch (error) {
    throw new Error(`[ultimate-seo] Could not read ${file}: ${(error as Error).message}`, { cause: error })
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`)
}

/** The file a saved record means, or nothing when it is gone. */
function findStored(file: string, rootDir: string): string | undefined {
  // Versions before 0.6.0 saved full paths, which point at the original after a copy.
  const at = file.lastIndexOf('/content/')
  const here = resolveFrom(rootDir, isAbsolute(file) && at >= 0 ? file.slice(at + 1) : file)
  return [here, resolveFrom(rootDir, file)].find(f => existsSync(f))
}
