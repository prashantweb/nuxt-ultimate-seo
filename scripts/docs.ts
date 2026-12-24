// Writes docs/rules.md and docs/commands.md from the code, so they cannot drift apart.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { GUIDELINES } from '../src/runtime/core/guide'

const root = new URL('../', import.meta.url)
const needs = {
  browser: 'Opens pages in Chrome or Edge',
  crawlers: 'Asks for pages under crawler names',
  pins: 'Needs Pinterest settings and a build',
  project: 'Run it in the project folder',
  live: 'Needs the live https address',
}
const groups = [...new Set(GUIDELINES.map(g => g.group))]
writeFileSync(new URL('docs/rules.md', root), `# The ${GUIDELINES.length} rules

What \`report\` goes through, where each rule is written down, and which findings belong to it. This page is made from the code with \`pnpm docs\`.

"Technical" means the rule follows from how the web works, not from a page by Google or Pinterest.

${groups.map(group => `## ${group}\n\n${GUIDELINES.filter(g => g.group === group).map(g => [
  `### ${g.title}`,
  `Source: ${g.url ? `[${g.source}](${g.url})` : g.source}`,
  g.codes.length ? `Findings: ${g.codes.map(c => `\`${c}\``).join(', ')}` : 'Findings: every code that starts with `pin-`',
  g.needs ? `${needs[g.needs]}.` : '',
  g.person ? `Only you can judge: ${g.person}` : '',
].filter(Boolean).join('\n\n')).join('\n\n')}`).join('\n\n')}
`)

const cli = fileURLToPath(new URL('bin/cli.mjs', root))
// eslint-disable-next-line no-control-regex
const help = (...args: string[]) => execFileSync('node', [cli, ...args, '--help'], { encoding: 'utf8' }).replace(/\x1B\[[0-9;]*m/g, '')
const names = help().match(/^USAGE .*? ([\w|-]+)$/m)![1]!.split('|')
const sections = names.map((name) => {
  const text = help(name)
  const about = text.split('\n')[0]!.replace(/ \(nuxt-ultimate-seo.*$/, '')
  const rows = (title: string) => (text.split(`${title}\n`)[1] ?? '').split(/\n[A-Z]+\n/)[0]!.split('\n').map(l => l.trim()).filter(Boolean).map((l) => {
    const [left, ...right] = l.split(/ {2,}/)
    return `| \`${left}\` | ${right.join(' ').replace(/\(Default: \)/, '').replace(/\|/g, '\\|').trim()} |`
  })
  const args = [...rows('ARGUMENTS'), ...rows('OPTIONS')]
  return `## ${name}\n\n${about}.\n\n| Setting | What it does |\n|---|---|\n${args.join('\n')}`
})
writeFileSync(new URL('docs/commands.md', root), `# Commands

Run any of them with \`npx nuxt-ultimate-seo <command>\`. They exit with code 1 when they find an error, and with 0 otherwise. This page is made from the code with \`pnpm docs\`.

${sections.join('\n\n')}
`)
