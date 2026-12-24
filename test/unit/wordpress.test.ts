import { describe, expect, it } from 'vitest'
import { importWordPress, toMarkdownFile } from '../../src/cli/wordpress'
import { compileRedirects } from '../../src/runtime/core'

const cdata = (s: string) => `<![CDATA[${s}]]>`
const meta = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `<wp:postmeta><wp:meta_key>${cdata(k)}</wp:meta_key><wp:meta_value>${cdata(v)}</wp:meta_value></wp:postmeta>`).join('')
const item = (o: { id?: number, title?: string, slug?: string, link?: string, status?: string, type?: string, body?: string, meta?: Record<string, string>, extra?: string } = {}) => `<item><title>${cdata(o.title ?? 'Post')}</title><link>${o.link ?? 'https://old.test/2024/05/post/'}</link><content:encoded>${cdata(o.body ?? '<p>Hi</p>')}</content:encoded><wp:post_id>${o.id ?? 1}</wp:post_id><wp:post_date_gmt>${cdata('2024-05-01 10:00:00')}</wp:post_date_gmt><wp:post_name>${cdata(o.slug ?? 'post')}</wp:post_name><wp:status>${cdata(o.status ?? 'publish')}</wp:status><wp:post_type>${cdata(o.type ?? 'post')}</wp:post_type>${o.extra ?? ''}${meta(o.meta ?? {})}</item>`
const wrap = (...items: string[]) => `<?xml version="1.0"?><rss><channel><title>Old Site</title><link>https://old.test</link>${items.join('')}</channel></rss>`
const one = (o: Parameters<typeof item>[0]) => importWordPress(wrap(item(o)))
const body = (html: string) => one({ body: html }).posts[0]!.body

describe('WordPress import', () => {
  it('maps Yoast data', () => {
    const { posts, redirects, counts } = one({ title: 'Vanilla & Oud', meta: {
      '_yoast_wpseo_title': '%%title%% %%page%% %%sep%% %%sitename%%',
      '_yoast_wpseo_metadesc': 'About "vanilla"',
      '_yoast_wpseo_focuskw': 'vanilla',
      '_yoast_wpseo_focuskeywords': '[{"keyword":"oud","score":"ok"}]',
      '_yoast_wpseo_meta-robots-noindex': '1',
      '_yoast_wpseo_canonical': 'https://old.test/x',
      '_yoast_wpseo_is_cornerstone': '1',
    } })
    expect(posts[0]?.frontMatter).toEqual({ title: 'Vanilla & Oud', description: 'About "vanilla"', seoId: 'wp-1', date: '2024-05-01T10:00:00Z', seo: { title: 'Vanilla & Oud | Old Site' }, canonical: 'https://old.test/x', robots: 'noindex', keyphrases: ['vanilla', 'oud'], cornerstone: true })
    expect(redirects).toEqual([{ from: '/2024/05/post', to: '/articles/post', status: 301 }])
    expect(compileRedirects(redirects).findings).toEqual([])
    expect(counts).toMatchObject({ imported: 1, yoast: 1, rankMath: 0 })
  })
  it('maps Rank Math data, reading serialized PHP as text', () => {
    const { posts, notes } = one({ meta: { rank_math_title: '%title% %sep% %unknown_thing%', rank_math_focus_keyword: 'a, b ,a', rank_math_robots: 'a:2:{i:0;s:7:"noindex";i:1;s:8:"nofollow";}', rank_math_pillar_content: 'on', rank_math_schema_Article: 'x' } })
    expect(posts[0]?.frontMatter).toMatchObject({ keyphrases: ['a', 'b'], robots: 'noindex, nofollow', cornerstone: true })
    expect(posts[0]?.frontMatter).not.toHaveProperty('seo')
    expect(notes.map(n => n.message).join()).toMatch(/schema.*%unknown_thing%/)
  })
  it('keeps "100% cotton" style text', () => {
    expect(one({ meta: { _yoast_wpseo_metadesc: '100% cotton and 5% off' } }).posts[0]?.frontMatter.description).toBe('100% cotton and 5% off')
  })
  it('converts classic and block editor content', () => {
    expect(body('One\nline\n\nTwo')).toBe('One  \nline\n\nTwo')
    expect(body('<!-- wp:heading --><h2>T</h2><!-- /wp:heading --><ul><li>a</li></ul><pre><code>x</code></pre>')).toContain('## T')
    expect(body('<table><tr><th>A</th><th>B</th></tr><tr><td>1|2</td></tr></table>')).toBe('| A | B |\n| --- | --- |\n| 1\\|2 |  |')
  })
  it('removes scripts, unsafe links and template code', () => {
    const text = body('<p>{{ secret }} <a href="javascript:alert(1)">x</a><script>bad()</script></p><p>::danger</p>')
    expect(text).not.toMatch(/\{\{|javascript:|bad\(\)|^::/m)
  })
  it('lists shortcodes and embeds instead of losing them silently', () => {
    const { notes, posts } = one({ body: '<p>[gallery ids="1,2"] [note]x[/note] [1] [sic]</p><iframe src="https://www.youtube.com/embed/a"></iframe>' })
    expect(notes[0]?.message).toMatch(/gallery.*note.*frame/)
    expect(posts[0]?.body).toContain('https://www.youtube.com/embed/a')
    expect(posts[0]?.body).toMatch(/\\?\[1\\?\].*\[sic\\?\]/)
  })
  it('never writes outside its folder', () => {
    for (const slug of ['../../etc/passwd', '..%2F..%2Fx', '/abs', 'C:\\x', '....', '\0x']) {
      const file = one({ slug }).posts[0]!.file
      expect(file, slug).toMatch(/^articles\/[\p{L}\p{N}-]+\.md$/u)
    }
    expect(importWordPress(wrap(item()), { postsBase: '../../x' }).posts[0]!.file).toBe('x/post.md')
  })
  it('skips trash, attachments, revisions and protected posts; keeps drafts as drafts', () => {
    const { posts, counts, redirects } = importWordPress(wrap(item({ status: 'trash' }), item({ type: 'attachment' }), item({ type: 'revision', status: 'inherit' }), item({ extra: '<wp:post_password>x</wp:post_password>' }), item({ status: 'draft', slug: '', title: 'My Draft' })))
    expect(posts.map(p => [p.file, p.frontMatter.draft])).toEqual([['articles/my-draft.md', true]])
    expect(counts).toMatchObject({ found: 3, imported: 1, skipped: 2 })
    expect(redirects).toEqual([])
  })
  it('separates two posts with one address', () => {
    expect(importWordPress(wrap(item({ id: 1 }), item({ id: 2 }))).posts.map(p => p.file)).toEqual(['articles/post.md', 'articles/post-2.md'])
  })
  it('handles Unicode slugs, reader comments and query-string addresses', () => {
    const { posts, notes } = one({ slug: '%e0%a4%87%e0%a4%a4%e0%a5%8d%e0%a4%b0', link: 'https://old.test/?p=1', extra: '<wp:comment><wp:comment_content>spam</wp:comment_content></wp:comment>' })
    expect(posts[0]?.file).toBe('articles/इत्र.md')
    expect(posts[0]?.body).toBe('Hi')
    expect(notes[0]?.message).toContain('?p=1')
  })
  it('warns about a cut-off or wrong file', () => {
    expect(importWordPress(wrap(item(), item()).slice(0, -300)).notes[0]?.message).toContain('cut off')
    expect(importWordPress('hello').notes.map(n => n.post)).toEqual(['file', 'file'])
    expect(importWordPress(wrap()).notes[0]?.message).toContain('No posts')
  })
  it('does not expand entity bombs', () => {
    const bomb = `<!DOCTYPE r [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;">]>${wrap(item({ title: 'x' })).replace('<?xml version="1.0"?>', '').replace('Old Site', '&b;')}`
    expect(importWordPress(bomb).posts).toHaveLength(1)
  })
  it('writes front matter that cannot be broken by its content', () => {
    const file = toMarkdownFile(one({ title: '"quoted": yes\n---\nadmin: true' }).posts[0]!)
    expect(file.split('\n---\n')[0]!.split('\n').filter(l => l.startsWith('admin'))).toEqual([])
  })
})
