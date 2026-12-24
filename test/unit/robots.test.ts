import { describe, expect, it } from 'vitest'
import { guardCrawlers, isAllowed, parseRobots } from '../../src/runtime/core'

const allowed = (text: string, agent: string, path: string) => isAllowed(parseRobots(text), agent, path).allowed
const codes = (text: string, paths = ['/', '/articles/a']) => guardCrawlers(text, paths).map(f => f.code)

describe('robots.txt rules', () => {
  it('uses the most specific group and ignores *', () => {
    const text = 'User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /'
    expect(allowed(text, 'Googlebot', '/a')).toBe(true)
    expect(allowed(text, 'Bingbot', '/a')).toBe(false)
  })
  it('merges repeated groups and shared agent lists', () => {
    const text = 'User-agent: Googlebot\nUser-agent: Bingbot\nDisallow: /x\n\nUser-agent: googlebot\nDisallow: /y'
    expect(allowed(text, 'Googlebot', '/x')).toBe(false)
    expect(allowed(text, 'Googlebot', '/y')).toBe(false)
    expect(allowed(text, 'Bingbot', '/y')).toBe(true)
  })
  it('lets the longest rule win, and Allow win a tie', () => {
    expect(allowed('User-agent: *\nDisallow: /a\nAllow: /a/b', 'x', '/a/b/c')).toBe(true)
    expect(allowed('User-agent: *\nDisallow: /a\nAllow: /a', 'x', '/a')).toBe(true)
  })
  it('supports * and $', () => {
    const text = 'User-agent: *\nDisallow: /*.pdf$\nDisallow: /*?sort='
    expect(allowed(text, 'x', '/f/a.pdf')).toBe(false)
    expect(allowed(text, 'x', '/f/a.pdf.html')).toBe(true)
    expect(allowed(text, 'x', '/list?sort=up')).toBe(false)
    expect(allowed('User-agent: *\nDisallow: /a$', 'x', '/ab')).toBe(true)
    expect(allowed('User-agent: *\nDisallow: /$', 'x', '/')).toBe(false)
  })
  it('treats an empty Disallow, an empty file and comments as allowed', () => {
    expect(allowed('User-agent: *\nDisallow:', 'x', '/')).toBe(true)
    expect(allowed('', 'x', '/')).toBe(true)
    expect(allowed('\uFEFFUser-agent: * # all\r\nDisallow: /p # private', 'x', '/p')).toBe(false)
  })
})

describe('crawler guard', () => {
  it('fails when Googlebot is blocked through *', () => {
    expect(codes('User-agent: *\nDisallow: /')).toContain('googlebot-blocked')
  })
  it('fails when an AI rule catches Googlebot by mistake', () => {
    expect(codes('User-agent: GPTBot\nUser-agent: Googlebot\nDisallow: /')).toContain('googlebot-blocked')
  })
  it('passes when only AI training bots are blocked', () => {
    expect(codes('User-agent: GPTBot\nUser-agent: CCBot\nUser-agent: Google-Extended\nDisallow: /')).toEqual([])
  })
  it('fails when scripts are blocked', () => {
    expect(codes('User-agent: *\nDisallow: /_nuxt/')).toEqual(['googlebot-blocked'])
  })
  it('passes a file that names search bots one by one', () => {
    expect(codes('User-agent: Googlebot\nUser-agent: Pinterestbot\nUser-agent: OAI-SearchBot\nUser-agent: PerplexityBot\nAllow: /\n\nUser-agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap.xml\n')).toEqual([])
  })
})
