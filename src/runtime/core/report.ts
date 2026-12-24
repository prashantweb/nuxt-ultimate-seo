import type { Finding } from './types'
import { sortFindings } from './audit'

const LABEL = { error: 'ERROR', warn: 'WARN ', info: 'INFO ' }

/** Plain-text report. Repeated findings are grouped after `limit` examples. */
export function formatFindings(findings: Finding[], limit = 5): string {
  const lines: string[] = []
  const shown = new Map<string, number>()
  const sorted = sortFindings(findings)
  for (const finding of sorted) {
    const count = (shown.get(finding.code) ?? 0) + 1
    shown.set(finding.code, count)
    if (count <= limit) {
      lines.push(`${LABEL[finding.severity]} ${finding.code}: ${finding.message}${finding.fix && count === 1 ? `\n      Fix: ${finding.fix}` : ''}`)
    }
    else if (count === limit + 1) {
      lines.push(`      ...and ${sorted.filter(f => f.code === finding.code).length - limit} more ${finding.code}`)
    }
  }
  return lines.join('\n')
}

export function summarize(findings: Finding[]): string {
  const count = (s: Finding['severity']) => findings.filter(f => f.severity === s).length
  return `${count('error')} errors, ${count('warn')} warnings, ${count('info')} notes`
}
