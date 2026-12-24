import { parseCsv } from './csv'

export interface SearchRow { name: string, clicks: number, impressions: number, ctr: number, position: number }
export interface SearchAdvice { kind: 'low-clicks' | 'nearly-there', row: SearchRow, message: string }

/** `1,234`, `1.234`, `3,5%` and `3.5%` all appear, depending on the account's language. */
function number(raw: string, whole = false): number {
  const value = raw.replace(/[%\s]/g, '')
  if (whole)
    return Number(value.replace(/[.,'’]/g, ''))
  return Number(value.replace(',', '.'))
}

/** Reads Pages.csv or Queries.csv from a Search Console export. The columns always come in this order. */
export function readSearchExport(text: string): SearchRow[] {
  const [head, ...rows] = parseCsv(text)
  if (!head || head.length < 5)
    throw new Error('This is not a Search Console export. Use Pages.csv or Queries.csv from Performance > Export.')
  return rows.map(([name, clicks, impressions, ctr, position], index) => {
    const row = { name: (name ?? '').trim(), clicks: number(clicks ?? '', true), impressions: number(impressions ?? '', true), ctr: number(ctr ?? '') / 100, position: number(position ?? '') }
    if (!row.name || [row.clicks, row.impressions, row.ctr, row.position].some(Number.isNaN))
      throw new Error(`Line ${index + 2} of the export could not be read.`)
    return row
  })
}

const BANDS = [[1, 3.5], [3.5, 7.5], [7.5, 12.5], [12.5, 20.5]] as const
const percent = (value: number) => `${(value * 100).toFixed(1)}%`

/**
 * Compares each row with your own average at a similar position, not with a
 * published click curve. Rows with few impressions prove nothing and are left out.
 */
export function readSearchAdvice(rows: SearchRow[], minimum = 100): SearchAdvice[] {
  const advice: SearchAdvice[] = []
  for (const [from, to] of BANDS) {
    const band = rows.filter(r => r.position >= from && r.position < to && r.impressions >= minimum)
    for (const row of band) {
      const others = band.filter(r => r !== row)
      const shown = others.reduce((sum, r) => sum + r.impressions, 0)
      const usual = shown ? others.reduce((sum, r) => sum + r.clicks, 0) / shown : 0
      if (others.length >= 3 && usual * row.impressions >= 5 && row.ctr < usual / 2)
        advice.push({ kind: 'low-clicks', row, message: `${row.name} gets ${percent(row.ctr)} clicks from ${row.impressions} views at position ${row.position.toFixed(1)}. Your others there get about ${percent(usual)}. Try a clearer title and description.` })
    }
  }
  for (const row of rows.filter(r => r.position >= 7.5 && r.position < 20.5 && r.impressions >= minimum))
    advice.push({ kind: 'nearly-there', row, message: `${row.name} is at position ${row.position.toFixed(1)} with ${row.impressions} views. Better content or more links to it may bring it to the first results.` })
  return advice.sort((a, b) => (a.kind === b.kind ? b.row.impressions - a.row.impressions : a.kind === 'low-clicks' ? -1 : 1))
}
