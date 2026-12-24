import { writeFile } from 'node:fs/promises'
import process from 'node:process'
import { version } from '../../package.json'
import { probeSite } from '../../src/cli/probe'
import { buildSite, CLEAN, FAULTS, scoreFindings, SITE } from './site'

const { findings } = await probeSite(SITE, { fetch: buildSite().fetch, max: 500 })
const { found, missed, alarms } = scoreFindings(findings)
const areas = [...new Set(FAULTS.map(f => f.area))]
const table = areas.map(a => `| ${a} | ${found.filter(f => f.area === a).length} of ${FAULTS.filter(f => f.area === a).length} |`).join('\n')
const text = `# Accuracy

Version ${version} finds ${found.length} of ${FAULTS.length} planted faults, with ${alarms.length} false alarms on ${Object.keys(CLEAN).length} clean pages.

| Area | Found |
|---|---|
${table}

Run it yourself with \`pnpm benchmark\`. The faults and clean pages are in \`test/benchmark/site.ts\`. We chose them ourselves, so read the score as a promise not to slip back, not as proof that every fault on every site is found.

## Planted faults

| Area | Fault | Finding |
|---|---|---|
${FAULTS.map(f => `| ${f.area} | ${f.what} | ${missed.includes(f) ? 'Missed' : `\`${f.codes[0]}\``} |`).join('\n')}
`
console.log(`Found ${found.length} of ${FAULTS.length}. False alarms: ${alarms.length}.`)
for (const f of missed)
  console.log(`MISSED ${f.id}: ${f.what}`)
for (const f of alarms)
  console.log(`ALARM  ${f.code} ${f.target}: ${f.message}`)
if (process.argv.includes('--write'))
  await writeFile(new URL('../../docs/ACCURACY.md', import.meta.url), text)
process.exitCode = missed.length || alarms.length ? 1 : 0
