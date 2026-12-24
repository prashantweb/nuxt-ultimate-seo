import type { RedirectRuleInput, RedirectStatus } from './types'

/** RFC 4180 parser. Detects `,`, `;` and tab from the header line. */
export function parseCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, '')
  const header = input.split(/\r?\n/, 1)[0] ?? ''
  const separator = [',', ';', '\t'].map(c => [c, header.split(c).length] as const).sort((a, b) => b[1] - a[1])[0]![0]
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < input.length; i++) {
    const char = input[i]!
    if (quoted) {
      if (char !== '"') {
        cell += char
      }
      else if (input[i + 1] === '"') {
        cell += '"'
        i++
      }
      else {
        quoted = false
      }
    }
    else if (char === '"' && !cell) {
      quoted = true
    }
    else if (char === separator) {
      row.push(cell)
      cell = ''
    }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n')
        i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    }
    else {
      cell += char
    }
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter(r => r.some(c => c.trim()))
}

const COLUMNS: Record<string, string[]> = {
  from: ['from', 'source', 'origin', 'old url', 'source url'],
  to: ['to', 'target', 'destination', 'new url', 'url to', 'destination url'],
  status: ['status code', 'type', 'code', 'header_code', 'redirection type', 'http code', 'status'],
  match: ['match', 'matching', 'format', 'regex'],
  state: ['status', 'state', 'enabled'],
}

export interface CsvImport {
  rules: RedirectRuleInput[]
  problems: { line: number, message: string }[]
}

/** Reads redirect exports from Yoast, Rank Math, or a plain from,to,status sheet. */
export function importRedirectsCsv(text: string): CsvImport {
  const [head, ...body] = parseCsv(text)
  if (!head)
    return { rules: [], problems: [{ line: 1, message: 'The file is empty.' }] }
  const names = head.map(h => h.trim().toLowerCase())
  const find = (key: string, skip?: number) => {
    for (const alias of COLUMNS[key]!) {
      const at = names.indexOf(alias)
      if (at >= 0 && at !== skip)
        return at
    }
    return -1
  }
  const from = find('from')
  const to = find('to')
  if (from < 0)
    return { rules: [], problems: [{ line: 1, message: `No source column found. Columns seen: ${names.join(', ')}.` }] }
  const status = find('status')
  const match = find('match')
  const state = find('state', status)

  const rules: RedirectRuleInput[] = []
  const problems: CsvImport['problems'] = []
  for (const [index, row] of body.entries()) {
    const line = index + 2
    const cell = (at: number) => (at < 0 ? '' : (row[at] ?? '').trim())
    if (/^(?:inactive|disabled|trashed|0|false|no)$/i.test(cell(state))) {
      problems.push({ line, message: `Skipped "${cell(from)}": it is switched off in the export.` })
      continue
    }
    const kind = cell(match).toLowerCase()
    const regex = ['regex', '1', 'true', 'yes'].includes(kind)
    if (kind && !regex && !['exact', 'plain', 'prefix', 'start', '0', 'false', 'no'].includes(kind)) {
      problems.push({ line, message: `Skipped "${cell(from)}": "${kind}" matching has no safe equivalent. Rewrite it as a regular expression.` })
      continue
    }
    const code = cell(status) ? Number(cell(status)) : 301
    let source = cell(from)
    let target = cell(to)
    if (!source) {
      problems.push({ line, message: 'Skipped: the source is empty.' })
      continue
    }
    if (!regex) {
      source = source.replace(/^https?:\/\/[^/]+/i, '') || '/'
      source = source.startsWith('/') ? source : `/${source}`
      if (kind === 'start' && !source.endsWith('/**'))
        source = `${source.replace(/\/$/, '')}/**`
    }
    // Both plugins export site-relative targets without the first slash.
    if (target && !/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(target))
      target = `/${target}`
    rules.push({
      from: source,
      ...(target && code !== 410 && code !== 451 ? { to: target } : {}),
      status: code as RedirectStatus,
      ...(regex ? { match: 'regex' as const } : {}),
    })
  }
  return { rules, problems }
}

/** `raw` keeps values exactly as they are, for files a machine reads. */
export function toCsv(rows: (string | number)[][], raw = false): string {
  return `${rows.map(row => row.map((value) => {
    let text = String(value)
    // Stop spreadsheets from running a value as a formula.
    if (!raw && /^[=+\-@\t\r]/.test(text))
      text = `'${text}`
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }).join(',')).join('\r\n')}\r\n`
}
