import type { Finding, PageHints, PageRecord, UrlManifest, Baseline } from '../runtime/core'
import { existsSync } from 'node:fs'
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import process from 'node:process'
import { defineCommand, runMain } from 'citty'
import { dirname, join, resolve } from 'pathe'
import { buildLinkGraph, checkLeaks, checkLinks, compareBaseline, compileRedirects, createBaseline, findCannibalization, githubNotes, hasNoindex, formatFindings, importRedirectsCsv, MIN_WORDS, PIN_LIMITS, pinCsvRows, pinKey, readSearchAdvice, readSearchExport, schedulePins, scoreContent, sortFindings, stripSlash, suggestLinks, summarize, toCsv } from '../runtime/core'
import { auditBuild } from './audit'
import { version } from '../../package.json'
import { readAddress } from './address'
import { findBrowser } from './browser'
import { compareSites } from './compare'
import { AGENTS, checkCrawlers } from './crawlers'
import { checkRendered, pickPages } from './hydrated'
import { findPrivate, readPublicFolder, readPublicSite } from './leaks'
import { createMcpHandler, serveMcp } from './mcp'
import { auditPins, loadLedger, loadPins } from './pins'
import { probeSite } from './probe'
import { reportPage, reportText, runReport } from './report'
import { importWordPress, toMarkdownFile } from './wordpress'

function finish(findings: Finding[], json: boolean, headline: string) {
  if (json)
    console.log(JSON.stringify({ summary: headline, findings: sortFindings(findings) }, null, 2))
  else
    console.log([formatFindings(findings), headline].filter(Boolean).join('\n\n'))
  if (findings.some(f => f.severity === 'error'))
    process.exitCode = 1
}

function whole(value: string, name: string, min: number, max: number): number {
  const number = Number(value)
  if (!Number.isInteger(number) || number < min || number > max)
    throw new Error(`${name} must be a whole number from ${min} to ${max}.`)
  return number
}

const isUrl = (target: string) => /^https?:\/\//i.test(target)

/** Every check that can run without a browser. */
async function checkAll(target: string, { site = '', cwd = '.', max = 200 }: { site?: string, cwd?: string, max?: number }) {
  const affiliates = await loadAffiliates(cwd)
  if (!isUrl(target) && !site)
    throw new Error('Give the public address of the site with --site, for example --site https://example.com.')
  const { findings, pages, address = '' } = isUrl(target) ? await probeSite(target, { site, max, affiliates }) : { ...await auditBuild(resolve(target), site, affiliates), address: undefined }
  const all = [...findings]
  const drafts = await findPrivate(resolve(cwd))
  const hidden = pages.filter(p => p.robots.some(hasNoindex)).map(p => p.path)
  const { files, skipped } = isUrl(target)
    ? { files: await readPublicSite(address, resolve(cwd), pages.map(p => p.path)), skipped: [] }
    : await readPublicFolder(resolve(target))
  all.push(...checkLeaks(files, drafts, hidden))
  if (skipped.length)
    all.push({ code: 'file-too-big', severity: 'info', evidence: 'technical', target: skipped[0], message: `${skipped.length} file(s) over 20 MB were not checked for drafts, for example ${skipped[0]}.` })
  return { findings: all, pages, drafts, files }
}

/** Affiliate hosts and paths named in the module's settings. */
async function loadAffiliates(cwd: string): Promise<string[]> {
  const file = resolve(cwd, '.data/ultimate-seo/site.json')
  return existsSync(file) ? (JSON.parse(await readFile(file, 'utf8')) as { affiliates?: string[] }).affiliates ?? [] : []
}

/** Pages from a live address or a build folder. */
async function loadPages(target: string, site = ''): Promise<PageRecord[]> {
  const pages = /^https?:\/\//i.test(target)
    ? (await probeSite(target, { site, images: false })).pages
    : (await auditBuild(resolve(target), site || 'https://localhost')).pages
  if (!pages.length)
    throw new Error(`No pages were found in ${target}. For pages rendered on request, give the live address instead of a folder.`)
  return pages
}

/** Keyphrases and cornerstone marks the module saved during the last build. */
async function loadHints(cwd: string): Promise<PageHints[]> {
  const file = resolve(cwd, '.data/ultimate-seo/documents.json')
  return existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) as PageHints[] : []
}

const target = { type: 'positional', description: 'Build folder or live address', default: '.output/public' } as const
const cwd = { type: 'string', description: 'Project folder', default: '.' } as const
const json = { type: 'boolean', description: 'Print JSON', default: false } as const

const main = defineCommand({
  meta: { name: 'nuxt-ultimate-seo', description: 'SEO checks for Nuxt sites' },
  subCommands: {
    audit: defineCommand({
      meta: { description: 'Check the prerendered pages of a build' },
      args: {
        site: { type: 'string', description: 'Public address, for example https://example.com', required: true },
        dir: { type: 'positional', description: 'Folder with the built pages', default: '.output/public' },
        json,
      },
      async run({ args }) {
        const { findings, pages } = await auditBuild(resolve(args.dir), args.site)
        finish(findings, args.json, `Checked ${pages.length} pages: ${summarize(findings)}.`)
      },
    }),
    probe: defineCommand({
      meta: { description: 'Check a live site, read-only' },
      args: {
        url: { type: 'positional', description: 'Site address', required: true },
        max: { type: 'string', description: 'Most pages to read', default: '200' },
        site: { type: 'string', description: 'Public address, when checking a preview or local copy', default: '' },
        json,
      },
      async run({ args }) {
        const max = Number(args.max)
        if (!Number.isInteger(max) || max < 1)
          throw new Error('--max must be a whole number above 0.')
        const { findings, pages, listed } = await probeSite(args.url, { max, site: args.site })
        finish(findings, args.json, `Read ${pages.length} pages (${listed} in the sitemap): ${summarize(findings)}.`)
      },
    }),
    links: defineCommand({
      meta: { description: 'Show how pages link to each other, with suggestions' },
      args: { target, cwd, json, max: { type: 'string', description: 'Most suggestions to show', default: '20' } },
      async run({ args }) {
        const pages = await loadPages(args.target)
        const hints = await loadHints(args.cwd)
        const graph = buildLinkGraph(pages)
        const findings = checkLinks(pages, hints, graph)
        const suggestions = suggestLinks(pages, hints)
        if (args.json) {
          console.log(JSON.stringify({ pages: [...graph.values()], findings: sortFindings(findings), suggestions }, null, 2))
          return
        }
        const rows = [...graph.values()].sort((a, b) => a.fromContent - b.fromContent || (a.path < b.path ? -1 : 1))
        console.log('Text links in | Clicks from home | Page')
        for (const row of rows)
          console.log(`${String(row.fromContent).padStart(13)} | ${String(row.depth ?? 'none').padStart(16)} | ${row.path}`)
        console.log(findings.length ? `\n${formatFindings(findings)}\n` : '')
        const shown = suggestions.slice(0, Number(args.max) || 20)
        console.log(shown.length ? 'Suggested links:' : 'No link suggestions.')
        for (const s of shown)
          console.log(`  ${s.from} -> ${s.to} (${s.reason === 'phrase' ? `its text already says "${s.phrase}"` : `similar topic, ${Math.round(s.score * 100)}%`})`)
      },
    }),
    content: defineCommand({
      meta: { description: 'Score page content as an editing aid' },
      args: { target, cwd, json, page: { type: 'string', description: 'Check one page only, for example /about', default: '' } },
      async run({ args }) {
        const pages = await loadPages(args.target)
        const hints = await loadHints(args.cwd)
        const phrases = new Map(hints.map(h => [stripSlash(h.path), h.keyphrases ?? []]))
        const wanted = args.page ? pages.filter(p => stripSlash(p.path) === stripSlash(args.page)) : pages
        if (!wanted.length)
          throw new Error(`${args.page} was not found.`)
        const reports = wanted.filter(p => p.status === 200 && !p.redirectedTo).map(p => scoreContent(p, phrases.get(stripSlash(p.path)))).sort((a, b) => (a.score ?? -1) - (b.score ?? -1))
        const overlap = args.page ? [] : findCannibalization(pages, hints)
        if (args.json) {
          console.log(JSON.stringify({ note: 'Scores are editing advice, not Google ranking signals.', reports, findings: overlap }, null, 2))
          return
        }
        const short = reports.filter(r => r.score === undefined)
        if (short.length)
          console.log(`Too short to judge (under ${MIN_WORDS} words): ${short.map(r => `${r.path} (${r.words})`).join(', ')}\n`)
        for (const report of reports.filter(r => r.score !== undefined)) {
          console.log(`${String(report.score).padStart(3)}/100  ${report.path} (${report.words} words)`)
          for (const check of report.checks.filter(c => c.status !== 'good'))
            console.log(`         ${check.status === 'poor' ? 'Fix' : 'Try'}: ${check.message}`)
        }
        if (overlap.length)
          console.log(`\n${formatFindings(overlap)}`)
        console.log('\nScores are editing advice, not Google ranking signals.')
      },
    }),
    ci: defineCommand({
      meta: { description: 'Run every check and fail only on new errors' },
      args: {
        target,
        cwd,
        json,
        site: { type: 'string', description: 'Public address of the site', default: '' },
        max: { type: 'string', description: 'Most pages to read from a live address', default: '200' },
        baseline: { type: 'string', description: 'File with the problems you already know', default: 'seo-baseline.json' },
        update: { type: 'boolean', description: 'Accept today\'s problems as known', default: false },
        strict: { type: 'boolean', description: 'Also fail on new warnings', default: false },
      },
      async run({ args }) {
        const { findings, pages } = await checkAll(args.target, { site: args.site, cwd: args.cwd, max: whole(args.max, '--max', 1, 100_000) })
        if (!pages.length)
          findings.push({ code: 'pages-unread', severity: 'error', evidence: 'technical', target: args.target, message: `No pages were found in ${args.target}, so nothing was checked.`, fix: 'For pages rendered on request, give the address of a preview instead of a folder.' })
        const file = resolve(args.cwd, args.baseline)
        if (args.update) {
          const baseline = createBaseline(findings, version)
          await writeFile(file, `${JSON.stringify(baseline, null, 2)}\n`)
          console.log(`Recorded ${baseline.findings.length} known problem(s) in ${args.baseline}. Commit this file.`)
          const open = findings.filter(f => f.severity === 'error' && !baseline.findings.some(b => b.code === f.code && b.target === (f.target ?? '')))
          if (open.length) {
            console.log(formatFindings(open))
            process.exitCode = 1
          }
          return
        }
        const saved = existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) as Baseline : undefined
        if (saved && (saved.version !== 1 || !Array.isArray(saved.findings)))
          throw new Error(`${args.baseline} is not a baseline file.`)
        const { fresh, known, fixed } = compareBaseline(findings, saved, version)
        const failing = fresh.filter(f => f.severity === 'error' || (args.strict && f.severity === 'warn'))
        const headline = `${failing.length ? 'Failed' : 'Passed'}: ${pages.length} pages, ${summarize(fresh)} new, ${known.length} known, ${fixed.length} fixed.`
        if (args.json) {
          console.log(JSON.stringify({ passed: !failing.length, summary: headline, fresh: sortFindings(fresh), known: sortFindings(known), fixed }, null, 2))
        }
        else {
          console.log([formatFindings(fresh), headline, fixed.length ? 'Run it again with --update to drop fixed problems from the baseline.' : ''].filter(Boolean).join('\n\n'))
          if (process.env.GITHUB_ACTIONS === 'true')
            console.log(githubNotes(fresh))
        }
        if (process.env.GITHUB_STEP_SUMMARY)
          await appendFile(process.env.GITHUB_STEP_SUMMARY, `### SEO checks\n\n${headline}\n\n\`\`\`\n${formatFindings(fresh).replace(/`{3,}/g, '')}\n\`\`\`\n`)
        if (failing.length)
          process.exitCode = 1
      },
    }),
    leaks: defineCommand({
      meta: { description: 'Look for drafts in what the public can read' },
      args: { target, cwd, json },
      async run({ args }) {
        const { findings, drafts, files } = await checkAll(args.target, { site: isUrl(args.target) ? '' : 'https://localhost', cwd: args.cwd })
        if (!files.length)
          throw new Error(`Nothing could be read at ${args.target}, so nothing was checked.`)
        const found = findings.filter(f => ['draft-public', 'draft-linked', 'hidden-page-listed', 'file-too-big'].includes(f.code))
        finish(found, args.json, `Looked for ${drafts.length} unpublished page(s) in ${files.length} public file(s): ${summarize(found)}.`)
      },
    }),
    hydrated: defineCommand({
      meta: { description: 'Compare what the server sends with what a browser shows' },
      args: {
        url: { type: 'positional', description: 'Site address', required: true },
        max: { type: 'string', description: 'Most pages to open', default: '10' },
        site: { type: 'string', description: 'Public address, when checking a preview or local copy', default: '' },
        browser: { type: 'string', description: 'Location of Chrome or Edge', default: '' },
        json,
      },
      async run({ args }) {
        const browser = findBrowser(args.browser)
        const { origin } = readAddress(args.url)
        const { pages } = await probeSite(args.url, { site: args.site, images: false })
        const paths = pickPages(pages.filter(p => p.status === 200 && !p.redirectedTo).map(p => p.path), whole(args.max, '--max', 1, 500))
        if (!paths.length)
          throw new Error(`No pages were found at ${args.url}. If the site lives under a path, include it.`)
        const { findings, checked } = await checkRendered(origin, args.site ? readAddress(args.site).origin : origin, paths, browser)
        finish(findings, args.json, `Compared ${checked} page(s) before and after JavaScript: ${summarize(findings)}.`)
      },
    }),
    crawlers: defineCommand({
      meta: { description: 'Ask for pages under the names of Google, Bing, Pinterest and AI search crawlers' },
      args: { url: { type: 'positional', description: 'Site address', required: true }, json },
      async run({ args }) {
        const { origin } = readAddress(args.url)
        const { pages, findings } = await probeSite(args.url, { images: false })
        const { findings: refused, asked } = await checkCrawlers(origin, pages)
        const all = [...findings.filter(f => f.code.endsWith('-blocked') && !f.code.startsWith('pin')), ...refused]
        finish(all, args.json, asked ? `Asked ${asked} time(s) under ${AGENTS.length} crawler names: ${summarize(all)}. These requests only imitate crawlers.` : 'No page could be opened, so nothing was checked.')
        if (!asked)
          process.exitCode = 1
      },
    }),
    compare: defineCommand({
      meta: { description: 'Show what a new version would change for search, before it goes live' },
      args: {
        next: { type: 'positional', description: 'Address of the new version (preview or local copy)', required: true },
        live: { type: 'positional', description: 'Address of the live site', required: true },
        max: { type: 'string', description: 'Most pages to read on each side', default: '500' },
        json,
      },
      async run({ args }) {
        const max = whole(args.max, '--max', 1, 100_000)
        const { findings, before, after } = await compareSites(args.next, args.live, { max })
        finish(findings, args.json, `Compared ${after} page(s) of the new version with ${before} live page(s): ${summarize(findings)}.`)
      },
    }),
    report: defineCommand({
      meta: { description: 'Test a site against the written rules of Google and Pinterest, one by one' },
      args: {
        url: { type: 'positional', description: 'Site address', required: true },
        cwd,
        json,
        site: { type: 'string', description: 'Public address, when checking a preview or local copy', default: '' },
        max: { type: 'string', description: 'Most pages to read', default: '200' },
        rendered: { type: 'string', description: 'Pages to open in a browser, 0 to skip', default: '10' },
        browser: { type: 'string', description: 'Location of Chrome or Edge', default: '' },
        html: { type: 'string', description: 'Write the report to this file, for example seo-report.html', default: '' },
      },
      async run({ args }) {
        if (!isUrl(args.url))
          throw new Error('Give an address, for example https://example.com. For a built site, start it first.')
        const result = await runReport(args.url, { site: args.site, cwd: args.cwd, max: whole(args.max, '--max', 1, 100_000), rendered: whole(args.rendered, '--rendered', 0, 500), browser: args.browser, check: checkAll })
        if (args.html)
          await writeFile(resolve(args.cwd, args.html), reportPage(result, version))
        console.log(args.json ? JSON.stringify(result, null, 2) : `${reportText(result)}${args.html ? `\n\nSaved as ${args.html}.` : ''}`)
        if (result.judged.some(j => j.verdict === 'fix'))
          process.exitCode = 1
      },
    }),
    'search-console': defineCommand({
      meta: { description: 'Find pages and searches worth improving in a Search Console export' },
      args: {
        file: { type: 'positional', description: 'Pages.csv or Queries.csv from Performance > Export', required: true },
        minimum: { type: 'string', description: 'Fewest views a row needs to count', default: '100' },
        json,
      },
      async run({ args }) {
        const rows = readSearchExport(await readFile(resolve(args.file), 'utf8'))
        const minimum = whole(args.minimum, '--minimum', 1, 1_000_000)
        const advice = readSearchAdvice(rows, minimum)
        if (args.json) {
          console.log(JSON.stringify({ rows: rows.length, advice }, null, 2))
          return
        }
        for (const [kind, title] of [['low-clicks', 'Seen but not clicked:'], ['nearly-there', 'Close to the first results:']] as const) {
          const list = advice.filter(a => a.kind === kind)
          if (list.length)
            console.log(`${title}\n${list.slice(0, 20).map(a => `  ${a.message}`).join('\n')}${list.length > 20 ? `\n  ...and ${list.length - 20} more` : ''}\n`)
        }
        const few = rows.filter(r => r.impressions < minimum).length
        console.log(`Read ${rows.length} row(s). ${few} had under ${minimum} views, too few to judge. Exports hold at most 1,000 rows, so a missing page may still have views.`)
      },
    }),
    mcp: defineCommand({
      meta: { description: 'Let an AI assistant read SEO checks for one site (MCP over stdio)' },
      args: {
        url: { type: 'positional', description: 'The only site it may read', required: true },
        max: { type: 'string', description: 'Most pages to read', default: '200' },
      },
      async run({ args }) {
        const { origin, base } = readAddress(args.url)
        const max = whole(args.max, '--max', 1, 5000)
        await serveMcp(createMcpHandler(async () => ({ origin, ...await probeSite(origin + base, { max }) }), { origin, base, version }))
      },
    }),
    'pins-done': defineCommand({
      meta: { description: 'Record Pins that are already on Pinterest, so they are not published again' },
      args: {
        cwd,
        page: { type: 'string', description: 'One page, for example /articles/vanilla', default: '' },
        before: { type: 'string', description: 'All pages dated before this day, YYYY-MM-DD', default: '' },
      },
      async run({ args }) {
        if (!args.page === !args.before)
          throw new Error('Choose what is already pinned: --page /articles/vanilla or --before 2026-12-01.')
        if (args.before && !/^\d{4}-\d{2}-\d{2}$/.test(args.before))
          throw new Error('--before must look like 2026-12-01.')
        const saved = await loadPins(args.cwd)
        const file = resolve(args.cwd, saved.ledger)
        const ledger = await loadLedger(file)
        const done = new Set(ledger.pins.map(p => p.key))
        const chosen = saved.pins.filter(p => p.main && (args.page ? stripSlash(p.path) === stripSlash(args.page) : p.date && p.date < args.before))
        if (!chosen.length)
          throw new Error(args.page ? `${args.page} has no Pin image, or was not found.` : `No page with a Pin image is dated before ${args.before}.`)
        const date = new Date().toISOString().slice(0, 10)
        const added = chosen.filter(p => !done.has(pinKey(p.id, p.main!)))
        ledger.pins.push(...added.map(p => ({ key: pinKey(p.id, p.main!), path: p.path, date })))
        await writeFile(file, `${JSON.stringify(ledger, null, 2)}\n`)
        console.log(`Recorded ${added.length} Pin(s) in ${saved.ledger}${chosen.length > added.length ? `; ${chosen.length - added.length} were there already` : ''}. Commit this file and build again.`)
      },
    }),
    pins: defineCommand({
      meta: { description: 'Check Pins, their images and their pages on a live or local site' },
      args: { url: { type: 'positional', description: 'Site address', required: true }, cwd, json },
      async run({ args }) {
        const saved = await loadPins(args.cwd)
        const { origin } = readAddress(args.url)
        const { pages, findings: crawl } = await probeSite(origin + readAddress(saved.site).base, { site: saved.site, images: false })
        const findings = [...await auditPins(saved, pages, origin), ...crawl.filter(f => f.message.includes('Pinterestbot'))]
        const claimed = pages.some(p => p.meta['p:domain_verify'])
        finish(findings, args.json, `Checked ${saved.pins.length} pages with content: ${summarize(findings)}.${claimed ? '' : ' No p:domain_verify tag was found. That is fine if Pinterest already shows the site as claimed.'}`)
      },
    }),
    'pins-csv': defineCommand({
      meta: { description: 'Plan Pins and write a file for Pinterest\'s bulk upload' },
      args: {
        cwd,
        json,
        start: { type: 'string', description: 'First day, YYYY-MM-DD (default: tomorrow)', default: '' },
        days: { type: 'string', description: 'Days to plan, at most 30', default: '30' },
        times: { type: 'string', description: 'Posting times in UTC, separated by commas', default: '18:00' },
        gap: { type: 'string', description: 'Days before the same page is pinned again', default: '7' },
        out: { type: 'string', description: 'File to write', default: 'pinterest-upload.csv' },
        write: { type: 'boolean', description: 'Write the file and record its Pins. Without it, only the plan is shown', default: false },
      },
      async run({ args }) {
        const saved = await loadPins(args.cwd)
        const ledgerFile = resolve(args.cwd, saved.ledger)
        const ledger = await loadLedger(ledgerFile)
        const days = whole(args.days, '--days', 1, PIN_LIMITS.daysAhead)
        const gapDays = whole(args.gap, '--gap', 1, 365)
        const today = new Date().toISOString().slice(0, 10)
        const start = args.start || new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
        if (start <= today)
          throw new Error('--start must be tomorrow or later, so there is time to upload the file.')
        // Pinterest looks 30 days ahead, counted from the day of the upload.
        const last = Math.round((Date.parse(today) - Date.parse(start)) / 86_400_000) + PIN_LIMITS.daysAhead + 1
        if (last < 1)
          throw new Error(`--start is more than ${PIN_LIMITS.daysAhead} days away, which Pinterest does not accept.`)
        const { rows, waiting, skipped } = schedulePins(saved.pins, { start, days: Math.min(days, last), times: args.times.split(',').map(t => t.trim()).filter(Boolean), gapDays, ledger, inFeed: new Set(saved.inFeed), boards: saved.boards })
        if (args.json && !args.write) {
          console.log(JSON.stringify({ rows, waiting, skipped }, null, 2))
          return
        }
        for (const s of skipped)
          console.log(`SKIP ${s.path}: ${s.reason}`)
        for (const r of rows)
          console.log(`${r.publish.replace('T', ' ').slice(0, 16)} UTC | ${r.design.board} | ${r.design.title} | ${r.path}`)
        if (!rows.length) {
          console.log('No new Pins to plan.')
          return
        }
        if (rows.some(r => !/\.(?:jpe?g|png)(?:$|[?#])/i.test(r.design.image)))
          console.log('\nNOTE Pinterest\'s upload guide names JPEG and PNG. Try one Pin first for other image types, such as WebP.')
        if (!args.write) {
          console.log(`\n${rows.length} Pin(s) planned, ${waiting} left for later. Nothing was written. Add --write to create the file.`)
          return
        }
        const files: string[] = []
        for (let at = 0; at < rows.length; at += PIN_LIMITS.rowsPerFile) {
          const name = at ? args.out.replace(/(\.[^.]*)?$/, `-${at / PIN_LIMITS.rowsPerFile + 1}$1`) : args.out
          files.push(resolve(args.cwd, name))
        }
        const taken = files.find(f => existsSync(f))
        if (taken)
          throw new Error(`${taken} already exists. Upload it, then move it away or choose another name with --out. Nothing was written.`)
        for (const [i, file] of files.entries())
          await writeFile(file, toCsv(pinCsvRows(rows.slice(i * PIN_LIMITS.rowsPerFile, (i + 1) * PIN_LIMITS.rowsPerFile), saved.site), true))
        ledger.pins.push(...rows.map(r => ({ key: r.key, path: r.path, date: r.publish.slice(0, 10) })))
        await writeFile(ledgerFile, `${JSON.stringify(ledger, null, 2)}\n`)
        console.log(`\nWrote ${rows.length} Pin(s) to ${files.join(', ')}. ${waiting} left for later.\nThey are recorded in ${saved.ledger}, so they will not be exported again. Commit that file.`)
      },
    }),
    'import-wp': defineCommand({
      meta: { description: 'Turn a WordPress export into Nuxt Content files' },
      args: {
        file: { type: 'positional', description: 'WordPress export (.xml)', required: true },
        out: { type: 'string', description: 'Content folder', default: 'content' },
        posts: { type: 'string', description: 'Address folder for posts', default: 'articles' },
        pages: { type: 'string', description: 'Address folder for pages', default: '' },
        write: { type: 'boolean', description: 'Write the files. Without it, only a report is shown', default: false },
        force: { type: 'boolean', description: 'Replace files that already exist', default: false },
      },
      async run({ args }) {
        const result = importWordPress(await readFile(resolve(args.file), 'utf8'), { postsBase: args.posts, pagesBase: args.pages })
        const out = resolve(args.out)
        const existing = result.posts.filter(p => existsSync(join(out, p.file)))
        if (args.write && existing.length && !args.force)
          throw new Error(`${existing.length} file(s) already exist, for example ${existing[0]!.file}. Nothing was written. Add --force to replace them.`)
        const csv = resolve(out, '..', 'wordpress-redirects.csv')
        if (args.write) {
          for (const post of result.posts) {
            const file = join(out, post.file)
            await mkdir(dirname(file), { recursive: true })
            await writeFile(file, toMarkdownFile(post))
          }
          await writeFile(csv, toCsv([['from', 'to', 'status'], ...result.redirects.map(r => [r.from, r.to!, r.status!])]))
        }
        for (const n of result.notes)
          console.log(`CHECK ${n.post}: ${n.message}`)
        const { found, imported, skipped, yoast, rankMath } = result.counts
        console.log(`\n${imported} of ${found} posts and pages ${args.write ? 'written' : 'can be imported'}, ${skipped} skipped. Yoast data: ${yoast}. Rank Math data: ${rankMath}. Redirects: ${result.redirects.length}.`)
        if (args.write)
          console.log(`Redirects are in ${csv}. Set ultimateSeo.redirects.csv to use them.`)
        else
          console.log('Nothing was written. Add --write to create the files.')
        if (result.notes.some(n => n.post === 'file'))
          process.exitCode = 1
      },
    }),
    redirects: defineCommand({
      meta: { description: 'Check a redirect CSV before using it' },
      args: {
        file: { type: 'positional', description: 'CSV file', required: true },
        hosts: { type: 'string', description: 'Other hosts to allow, separated by commas', default: '' },
        json,
      },
      async run({ args }) {
        const { rules, problems } = importRedirectsCsv(await readFile(resolve(args.file), 'utf8'))
        const compiled = compileRedirects(rules, { allowedHosts: args.hosts.split(',').map(h => h.trim()).filter(Boolean) })
        const findings: Finding[] = [
          ...problems.map(p => ({ code: 'csv-row', severity: 'warn' as const, evidence: 'technical' as const, message: `Line ${p.line}: ${p.message}` })),
          ...compiled.findings,
        ]
        finish(findings, args.json, `${compiled.rules.length} of ${rules.length + problems.length} rules can be used: ${summarize(findings)}.`)
      },
    }),
    accept: defineCommand({
      meta: { description: 'Record the URLs of the build that just went live' },
      args: { cwd: { type: 'string', description: 'Project folder', default: '.' } },
      async run({ args }) {
        const pending = resolve(args.cwd, '.data/ultimate-seo/pending.json')
        if (!existsSync(pending)) {
          console.log('Nothing to record: URLs have not changed since the last build.')
          return
        }
        const { file, manifest } = JSON.parse(await readFile(pending, 'utf8')) as { file: string, manifest: UrlManifest }
        await writeFile(resolve(args.cwd, file), `${JSON.stringify(manifest, null, 2)}\n`)
        await rm(pending)
        console.log(`Recorded ${manifest.entries.length} URLs and ${manifest.redirects?.length ?? 0} redirect(s) in ${file}. Commit this file.`)
      },
    }),
  },
})

runMain(main)
