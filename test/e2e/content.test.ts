import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cleanup, copyFixture, nuxt, root, run } from './helpers'

let dir: string
const cli = (...args: string[]) => run('node', [join(root, 'bin/cli.mjs'), ...args], dir)
// Vue leaves comment markers around slots; they are not part of the page.
const html = async (path: string) => (await readFile(join(dir, `.output/public${path}/index.html`), 'utf8')).replace(/<!--.*?-->/g, '')
const setRules = async (rules: string) => {
  const file = join(dir, 'nuxt.config.ts')
  const text = (await readFile(file, 'utf8')).replace(/\n {4}autoLink: .*/, '')
  await writeFile(file, text.replace('ultimateSeo: {\n    trailing', `ultimateSeo: {\n    autoLink: ${rules},\n    trailing`))
}

beforeAll(async () => {
  expect((await run('npx', ['nuxt-module-build', 'build'], root)).code).toBe(0)
  dir = await copyFixture()
  await writeFile(join(dir, 'content/articles/1.vanilla.md'), '---\ntitle: Vanilla\nkeyphrases: [vanilla perfume]\ncornerstone: true\n---\n\n# Vanilla\n\nVanilla goes well with oud and oud goes with vanilla.\n\n## About oud\n\nSee `oud` in code. Read about us.\n')
  await writeFile(join(dir, 'content/articles/2.oud.md'), '---\ntitle: Oud\nautoLink: false\n---\n\n# Oud\n\nOud and vanilla perfume work well together on cold winter evenings. It dries down slowly on skin and stays close for most of the day. It dries down slowly on skin and stays close for most of the day. It dries down slowly on skin and stays close for most of the day. It dries down slowly on skin and stays close for most of the day. It dries down slowly on skin and stays close for most of the day. It dries down slowly on skin and stays close for most of the day. It dries down slowly on skin and stays close for most of the day. It dries down slowly on skin and stays close for most of the day. It dries down slowly on skin and stays close for most of the day. It dries down slowly on skin and stays close for most of the day. \n')
  await writeFile(join(dir, 'app/pages/index.vue'), '<template><main><h1>Home</h1><NuxtLink to="/articles/vanilla">Vanilla</NuxtLink> <NuxtLink to="/articles/oud">Oud</NuxtLink></main></template>')
  await setRules(`{ enabled: true, rules: [{ phrase: 'oud', to: '/articles/oud' }, { phrase: 'vanilla', to: '/articles/vanilla' }, { phrase: 'about us', to: '/about' }] }`)
  const build = await nuxt(dir, 'generate')
  expect(build.code, build.output).toBe(0)
  expect(build.output).not.toContain('autolink-target')
})
afterAll(cleanup)

describe('auto-linker in a real build', () => {
  it('links once, outside headings and code, never to the page itself', async () => {
    const main = (await html('/articles/vanilla')).split('<main>')[1]!.split('</main>')[0]!
    expect(main.match(/href="\/articles\/oud"/g)).toHaveLength(1)
    expect(main).toMatch(/href="\/about"[^>]*>about us/)
    expect(main).not.toContain('href="/articles/vanilla"')
    expect(main).toMatch(/<code[^>]*>oud<\/code>/)
  })
  it('respects autoLink: false', async () => {
    expect((await html('/articles/oud')).split('<main>')[1]).not.toMatch(/<main>.*href="\/articles\/vanilla"/)
  })
  it('updates cached pages when only the rules change, and warns about a missing page', async () => {
    await setRules(`{ enabled: true, rules: [{ phrase: 'oud', to: '/nowhere' }] }`)
    const build = await nuxt(dir, 'generate')
    expect(build.output).toMatch(/0 cached/)
    expect(build.output).toContain('autolink-target')
    expect(await html('/articles/vanilla')).toContain('href="/nowhere"')
  })
  it('removes its links when switched off', async () => {
    await setRules(`{ enabled: false, rules: [] }`)
    const build = await nuxt(dir, 'generate')
    expect(build.code, build.output).toBe(0)
    expect(await html('/articles/vanilla')).not.toContain('href="/nowhere"')
  })
  it('stops when it is listed after Nuxt Content', async () => {
    const copy = await copyFixture()
    const file = join(copy, 'nuxt.config.ts')
    await writeFile(file, (await readFile(file, 'utf8')).replace(`[ultimateSeo, '@nuxt/content']`, `['@nuxt/content', ultimateSeo]`).replace('ultimateSeo: {\n    trailing', `ultimateSeo: {\n    autoLink: { enabled: true, rules: [] },\n    trailing`))
    const build = await nuxt(copy)
    expect(build.code).not.toBe(0)
    expect(build.output).toContain('to come before "@nuxt/content"')
  })
})

describe('a project folder that was moved or copied', () => {
  it('counts every page once, also with a record from before 0.6.0', async () => {
    const record = '.data/ultimate-seo/documents.json'
    const stored = JSON.parse(await readFile(join(dir, record), 'utf8')) as { file: string }[]
    expect(stored.map(d => d.file)).toContain('content/articles/2.oud.md')
    const urls = await readFile(join(dir, 'seo-urls.json'), 'utf8')
    for (const old of [false, true]) {
      const copy = await copyFixture()
      await cp(dir, copy, { recursive: true, force: true, filter: from => !/node_modules|\.nuxt|\.output/.test(from.slice(dir.length)) })
      if (old)
        await writeFile(join(copy, record), JSON.stringify(stored.map(d => ({ ...d, file: join(dir, d.file) }))))
      const file = join(copy, 'content/articles/2.oud.md')
      await writeFile(file, `${await readFile(file, 'utf8')}\nOne more line.\n`)
      const build = await nuxt(copy, 'generate')
      expect(build.code, build.output).toBe(0)
      expect(build.output).not.toContain('collision')
      expect(JSON.parse(await readFile(join(copy, 'seo-urls.json'), 'utf8')).entries).toEqual(JSON.parse(urls).entries)
    }
  })
})

describe('commands on a finished build', () => {
  it('links: shows the graph and suggestions', async () => {
    const { code, output } = await cli('links')
    expect(code, output).toBe(0)
    expect(output).toContain('/articles/oud -> /articles/vanilla (its text already says "vanilla perfume")')
  })
  it('content: gives advice, and reads keyphrases from front matter', async () => {
    const report = JSON.parse((await cli('content', '--json')).output) as { reports: { path: string, checks: { message: string }[] }[] }
    expect(JSON.stringify(report.reports.find(r => r.path === '/articles/vanilla'))).toContain('vanilla perfume')
    const { output } = await cli('content')
    expect(output).toMatch(/Too short to judge .*\/articles\/vanilla \(17\)/)
    expect(output).toContain('not Google ranking signals')
  })
  it('audit: still works', async () => {
    expect((await cli('audit', '--site', 'https://s.test')).output).toContain('Checked')
  })
})

describe('WordPress import into a real site', () => {
  it('shows a report first, writes on request, and never replaces files by accident', async () => {
    await writeFile(join(dir, 'export.xml'), `<rss><channel><title>Old</title><item><title><![CDATA[Amber: "warm" notes]]></title><link>https://old.test/2024/amber/</link><content:encoded><![CDATA[<p>{{ $config }} Amber is <strong>warm</strong>.</p><p>::alert</p>]]></content:encoded><wp:post_id>9</wp:post_id><wp:post_name>amber</wp:post_name><wp:status>publish</wp:status><wp:post_type>post</wp:post_type><wp:postmeta><wp:meta_key>_yoast_wpseo_focuskw</wp:meta_key><wp:meta_value>amber perfume</wp:meta_value></wp:postmeta></item></channel></rss>`)
    expect((await cli('import-wp', 'export.xml')).output).toContain('Nothing was written')
    const written = await cli('import-wp', 'export.xml', '--write')
    expect(written.code, written.output).toBe(0)
    expect(await readFile(join(dir, 'wordpress-redirects.csv'), 'utf8')).toBe('from,to,status\r\n/2024/amber,/articles/amber,301\r\n')
    const again = await cli('import-wp', 'export.xml', '--write')
    expect(again.code).not.toBe(0)
    expect(again.output).toContain('Nothing was written')
  })
  it('builds the imported page with its text intact', async () => {
    await mkdir(join(dir, 'app/pages'), { recursive: true })
    await writeFile(join(dir, 'app/pages/index.vue'), '<template><main><NuxtLink to="/articles/amber">Amber</NuxtLink></main></template>')
    const build = await nuxt(dir, 'generate')
    expect(build.code, build.output).toBe(0)
    const page = await html('/articles/amber')
    const main = page.split('<main>')[1]!.split('</main>')[0]!.replace(/<[^>]+>/g, '')
    expect(page).toContain('Amber: &quot;warm&quot; notes')
    expect(main).toContain('{{ $config }} Amber is warm.')
    expect(main).toContain('::alert')
  })
})
