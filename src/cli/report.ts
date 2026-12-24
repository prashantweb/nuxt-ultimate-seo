import type { Finding, Judged, PageRecord, Verdict } from '../runtime/core'
import { existsSync } from 'node:fs'
import { resolve } from 'pathe'
import { buildLinkGraph, checkLinks, checkPinPages, judge, sortFindings } from '../runtime/core'
import { readAddress } from './address'
import { findBrowser } from './browser'
import { checkCrawlers } from './crawlers'
import { checkRendered, pickPages } from './hydrated'
import { auditPins, loadPins } from './pins'

export interface Report { site: string, date: string, pages: number, rendered: number, judged: Judged[], other: Finding[] }
interface Options {
  site: string
  cwd: string
  max: number
  rendered: number
  browser: string
  check: (target: string, options: { site: string, cwd: string, max: number }) => Promise<{ findings: Finding[], pages: PageRecord[] }>
}

/** Runs everything that applies, and says plainly what was not tested. */
export async function runReport(url: string, { site, cwd, max, rendered, browser, check }: Options): Promise<Report> {
  const { origin } = readAddress(url)
  const done = new Set<string>()
  const { findings, pages } = await check(url, { site, cwd, max })
  findings.push(...checkLinks(pages, [], buildLinkGraph(pages)).filter(f => f.code !== 'links-generic-text'))
  if (origin.startsWith('https:'))
    done.add('live')
  if (existsSync(resolve(cwd, 'content')))
    done.add('project')

  const crawlers = await checkCrawlers(origin, pages)
  findings.push(...crawlers.findings)
  if (crawlers.asked)
    done.add('crawlers')

  let opened = 0
  if (rendered) {
    let found = ''
    try {
      found = findBrowser(browser)
    }
    catch (error) {
      if (browser)
        throw error
    }
    if (found) {
      const paths = pickPages(pages.filter(p => p.status === 200 && !p.redirectedTo).map(p => p.path), rendered)
      const result = await checkRendered(origin, site ? readAddress(site).origin : origin, paths, found)
      findings.push(...result.findings)
      opened = result.checked
      if (opened)
        done.add('browser')
    }
  }

  const saved = existsSync(resolve(cwd, '.data/ultimate-seo/pins.json')) ? await loadPins(cwd) : undefined
  if (saved) {
    findings.push(...await auditPins(saved, pages, origin))
    done.add('pins')
  }
  else if (pages.some(p => p.meta['p:domain_verify'])) {
    findings.push(...checkPinPages(pages))
  }

  const seen = new Set<string>()
  const unique = sortFindings(findings).filter((f) => {
    const key = `${f.code}|${f.target}|${f.message}`
    return !seen.has(key) && seen.add(key)
  })
  const judged = judge(unique, done)
  const placed = new Set(judged.flatMap(j => j.findings))
  return { site: site || url, date: new Date().toISOString().slice(0, 10), pages: pages.length, rendered: opened, judged, other: unique.filter(f => !placed.has(f)) }
}

const LABEL: Record<Verdict, string> = { pass: 'PASS', note: 'PASS', improve: 'IMPROVE', fix: 'FIX', untested: 'NOT TESTED' }
const count = (report: Report, ...verdicts: Verdict[]) => report.judged.filter(j => verdicts.includes(j.verdict)).length
const headline = (r: Report) => `${count(r, 'pass', 'note')} of ${r.judged.length} rules passed, ${count(r, 'improve')} to improve, ${count(r, 'fix')} to fix, ${count(r, 'untested')} not tested.`
const HOW: Record<string, string> = {
  browser: 'Needs Chrome or Edge on this computer.',
  crawlers: 'No page could be opened.',
  pins: 'Needs Pinterest settings and a build in this project.',
  project: 'Run it in the project folder.',
  live: 'Needs the live https address.',
}

export function reportText(report: Report, limit = 3): string {
  const lines = [`SEO report for ${report.site}, ${report.date}`, `Read ${report.pages} pages, opened ${report.rendered} in a browser.`]
  let group = ''
  for (const { guideline, verdict, findings } of report.judged) {
    if (guideline.group !== group) {
      group = guideline.group
      lines.push('', group)
    }
    lines.push(`  ${LABEL[verdict].padEnd(10)} ${guideline.title}`)
    if (verdict === 'untested')
      lines.push(`             ${HOW[guideline.needs!]}`)
    const open = findings.filter(f => f.severity !== 'info')
    for (const finding of open.slice(0, limit))
      lines.push(`             ${finding.message}`)
    if (open.length > limit)
      lines.push(`             ...and ${open.length - limit} more`)
  }
  const questions = report.judged.filter(j => j.guideline.person)
  lines.push('', 'Only you can judge', ...questions.map(q => `  - ${q.guideline.person}`), '', headline(report), 'Passing every rule does not promise a ranking.')
  return lines.join('\n')
}

const escape = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** The report as one file that can be mailed or printed. */
export function reportPage(report: Report, version: string): string {
  const groups = [...new Set(report.judged.map(j => j.guideline.group))]
  const row = ({ guideline: g, verdict, findings }: Judged) => {
    const list = findings.length
      ? `<ul>${findings.slice(0, 50).map(f => `<li>${escape(f.message)}${f.fix ? ` <span class="how">${escape(f.fix)}</span>` : ''}</li>`).join('')}${findings.length > 50 ? `<li>...and ${findings.length - 50} more</li>` : ''}</ul>`
      : ''
    return `<li class="rule"><div class="line"><span class="tag ${verdict}">${LABEL[verdict].toLowerCase()}</span><strong>${escape(g.title)}</strong>${g.url ? `<a href="${escape(g.url)}">${escape(g.source)}</a>` : `<span class="soft">${escape(g.source)}</span>`}</div>${verdict === 'untested' ? `<p class="soft">${escape(HOW[g.needs!]!)}</p>` : ''}${list}</li>`
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>SEO report for ${escape(report.site)}</title>
<style>
:root { color-scheme: light dark; --text: #16211d; --soft: #5b6a64; --line: #d9e0dc; --back: #fff; --good: #0b6b4f; --warn: #8a5a00; --bad: #a32020; }
@media (prefers-color-scheme: dark) { :root { --text: #e6ece9; --soft: #9aaaa3; --line: #2b3733; --back: #121816; --good: #5fcfa5; --warn: #e6b450; --bad: #ff8b84; } }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 860px; padding: 32px 20px 64px; font: 16px/1.55 system-ui, sans-serif; color: var(--text); background: var(--back); }
h1 { font-size: 26px; line-height: 1.25; margin: 0 0 8px; overflow-wrap: anywhere; }
h2 { font-size: 18px; margin: 36px 0 4px; }
ul { margin: 0; padding: 0; list-style: none; }
.rule { padding: 12px 0; border-top: 1px solid var(--line); }
.line { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; }
.line strong { font-weight: 600; flex: 1 1 260px; }
.line a, .soft, .how { color: var(--soft); font-size: 14px; }
.tag { font-size: 13px; font-weight: 600; min-width: 84px; }
.pass, .note { color: var(--good); } .improve { color: var(--warn); } .fix { color: var(--bad); } .untested { color: var(--soft); }
.rule ul { margin: 8px 0 0; padding-left: 18px; list-style: disc; font-size: 15px; }
.rule li { margin: 4px 0; overflow-wrap: anywhere; }
.rule p { margin: 4px 0 0; }
.ask { padding-left: 18px; list-style: disc; }
.ask li { margin: 6px 0; }
@media print { body { max-width: none; } .rule { break-inside: avoid; } }
</style>
</head>
<body>
<h1>SEO report for ${escape(report.site)}</h1>
<p>${escape(headline(report))}</p>
<p class="soft">${report.date}. Read ${report.pages} pages and opened ${report.rendered} in a browser, with nuxt-ultimate-seo ${escape(version)}.</p>
${groups.map(g => `<h2>${escape(g)}</h2>\n<ul>${report.judged.filter(j => j.guideline.group === g).map(row).join('\n')}</ul>`).join('\n')}
<h2>Only you can judge</h2>
<ul class="ask">${report.judged.filter(j => j.guideline.person).map(j => `<li>${escape(j.guideline.person!)}</li>`).join('')}</ul>
<p class="soft">Passing every rule does not promise a ranking. It means none of these known problems is in the way.</p>
</body>
</html>
`
}
