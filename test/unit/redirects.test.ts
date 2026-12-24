import { describe, expect, it } from 'vitest'
import { checkRegex, compileRedirects, createMatcher, MAX_REGEX_PATH, toCloudflareRedirects, trace } from '../../src/runtime/core'
import type { RedirectRuleInput } from '../../src/runtime/core'

const go = (rules: RedirectRuleInput[], path: string, query = '', allowedHosts: string[] = []) => {
  const compiled = compileRedirects(rules, { allowedHosts })
  expect(compiled.findings.filter(f => f.severity === 'error')).toEqual([])
  return createMatcher(compiled.rules).match(path, query)
}
const codes = (rules: RedirectRuleInput[], options = {}) => compileRedirects(rules, options).findings.map(f => f.code)

describe('matching', () => {
  it('matches exact paths with or without a trailing slash', () => {
    const rules = [{ from: '/old', to: '/new' }]
    expect(go(rules, '/old')?.location).toBe('/new')
    expect(go(rules, '/old/')?.location).toBe('/new')
    expect(go(rules, '/older')).toBeUndefined()
    expect(go(rules, '/old/child')).toBeUndefined()
  })

  it('matches prefixes only at a path boundary and keeps the rest', () => {
    const rules = [{ from: '/blog/**', to: '/articles/**' }]
    expect(go(rules, '/blog')?.location).toBe('/articles')
    expect(go(rules, '/blog/a/b')?.location).toBe('/articles/a/b')
    expect(go(rules, '/blogger')).toBeUndefined()
  })

  it('sends a whole section to one page when the target has no /**', () => {
    expect(go([{ from: '/shop/**', to: '/closed' }], '/shop/x/y')?.location).toBe('/closed')
  })

  it('moves a section to the root', () => {
    expect(go([{ from: '/en/**', to: '/**' }], '/en/about')?.location).toBe('/about')
    expect(go([{ from: '/en/**', to: '/**' }], '/en')?.location).toBe('/')
  })

  it('prefers exact, then the longest prefix, then patterns', () => {
    const rules: RedirectRuleInput[] = [
      { from: '/a/.*', to: '/regex', match: 'regex' },
      { from: '/a/**', to: '/short' },
      { from: '/a/b/**', to: '/long' },
      { from: '/a/b/c', to: '/exact' },
    ]
    expect(go(rules, '/a/b/c')?.location).toBe('/exact')
    expect(go(rules, '/a/b/d')?.location).toBe('/long')
    expect(go(rules, '/a/z')?.location).toBe('/short')
  })

  it('fills captures from a pattern', () => {
    const rules: RedirectRuleInput[] = [{ from: '^/(\\d{4})/(\\d{2})/(.+)$', to: '/articles/$3?y=$1', match: 'regex' }]
    expect(go(rules, '/2024/05/vanilla')?.location).toBe('/articles/vanilla?y=2024')
    expect(go([{ from: '/s/(.+)', to: '/find?q=$1', match: 'regex' }], '/s/a&admin=1')?.location).toBe('/find?q=a%26admin%3D1')
  })

  it('returns 410 and 451 without a destination', () => {
    expect(go([{ from: '/gone', status: 410 }], '/gone')).toMatchObject({ status: 410 })
    expect(go([{ from: '/law', status: 451 }], '/law')?.location).toBeUndefined()
  })

  it.each([301, 302, 307, 308] as const)('keeps status %i', (status) => {
    expect(go([{ from: '/a', to: '/b', status }], '/a')?.status).toBe(status)
  })
})

describe('query strings', () => {
  it('preserves by default, and the target wins on a clash', () => {
    expect(go([{ from: '/a', to: '/b?ref=x' }], '/a', 'ref=evil&utm_source=n')?.location).toBe('/b?ref=x&utm_source=n')
  })
  it('drops when asked', () => {
    expect(go([{ from: '/a', to: '/b', query: 'drop' }], '/a', 'x=1')?.location).toBe('/b')
  })
  it('keeps the fragment last', () => {
    expect(go([{ from: '/a', to: '/b#part' }], '/a', 'x=1')?.location).toBe('/b?x=1#part')
  })
})

describe('encoding', () => {
  it('treats raw and encoded Unicode as the same address', () => {
    const rules = [{ from: '/café', to: '/coffee' }, { from: '/इत्र', to: '/attar' }]
    expect(go(rules, '/caf%C3%A9')?.location).toBe('/coffee')
    expect(go(rules, '/caf%c3%a9')?.location).toBe('/coffee')
    expect(go(rules, encodeURI('/इत्र'))?.location).toBe('/attar')
  })
  it('encodes Unicode destinations', () => {
    expect(go([{ from: '/a', to: '/café' }], '/a')?.location).toBe('/caf%C3%A9')
  })
  it('does not decode twice', () => {
    const rules = [{ from: '/a%2Fb', to: '/x' }]
    expect(go(rules, '/a%252Fb')).toBeUndefined()
    expect(go(rules, '/a/b')).toBeUndefined()
    expect(go(rules, '/a%2fb')?.location).toBe('/x')
  })
  it('survives malformed encoding', () => {
    expect(() => go([{ from: '/a', to: '/b' }], '/%E0%A4%A')).not.toThrow()
    expect(() => go([{ from: '/a', to: '/b' }], '/\uD800')).not.toThrow()
  })
  it('is case sensitive', () => {
    expect(go([{ from: '/Old', to: '/new' }], '/old')).toBeUndefined()
  })
})

describe('open redirects', () => {
  it.each(['//evil.com', '/\\evil.com', '\\\\evil.com', '/%5C/evil.com', '///evil.com', '/%09/evil.com'])('never leaves the site for %s', (attack) => {
    const rules: RedirectRuleInput[] = [
      { from: '/go/**', to: '/**' },
      { from: '/r/(.*)', to: '/$1', match: 'regex' },
      { from: '/s(.*)', to: '$1', match: 'regex' },
    ]
    const compiled = compileRedirects(rules).rules
    const matcher = createMatcher(compiled)
    for (const prefix of ['/go', '/go/', '/r/', '/s']) {
      const location = matcher.match(prefix + attack)?.location
      if (location)
        expect(new URL(location, 'https://site.test').host).toBe('site.test')
    }
  })
  it('strips line breaks from the destination', () => {
    const location = go([{ from: '/go/**', to: '/**' }], '/go/a\r\nSet-Cookie:x', 'q=1\r\nX: y')!.location!
    expect(location).not.toMatch(/[\r\n]/)
  })
  it('requires external hosts to be allowed', () => {
    expect(codes([{ from: '/a', to: 'https://other.com/x' }])).toEqual(['redirect-invalid'])
    expect(go([{ from: '/a', to: 'https://other.com/x' }], '/a', '', ['other.com'])?.location).toBe('https://other.com/x')
  })
  it('refuses look-alike and dangerous destinations', () => {
    const allowedHosts = ['other.com']
    for (const to of ['https://other.com.evil.com', 'https://other.com@evil.com', '//other.com', 'javascript:alert(1)', 'https://$1/x', 'new'])
      expect(codes([{ from: '/a', to }], { allowedHosts }), to).toEqual(['redirect-invalid'])
  })
})

describe('loops and chains', () => {
  it('rejects A > B > A and removes both rules', () => {
    const { rules, findings } = compileRedirects([{ from: '/a', to: '/b' }, { from: '/b', to: '/a' }])
    expect(rules).toEqual([])
    expect(findings.map(f => f.code)).toEqual(['redirect-loop', 'redirect-loop'])
  })
  it('rejects a redirect to itself, including slash and encoding variants', () => {
    for (const to of ['/a', '/a/', '/%61', '/a?x=1'])
      expect(codes([{ from: '/a', to }]), to).toContain('redirect-loop')
  })
  it('rejects a prefix that grows forever', () => {
    expect(codes([{ from: '/a/**', to: '/a/b/**' }])).toContain('redirect-loop')
  })
  it('rejects a loop that runs through a prefix', () => {
    expect(codes([{ from: '/a/**', to: '/b/**' }, { from: '/b/**', to: '/a/**' }])).toContain('redirect-loop')
  })
  it('allows a section to collapse into its own index', () => {
    const rules = [{ from: '/docs/**', to: '/docs' }]
    expect(codes(rules)).toEqual([])
    expect(go(rules, '/docs/x')?.location).toBe('/docs')
    expect(go(rules, '/docs')).toBeUndefined()
  })
  it('shortens permanent chains and keeps their query', () => {
    const { rules, findings } = compileRedirects([{ from: '/a', to: '/b?x=1' }, { from: '/b', to: '/c' }, { from: '/c', to: '/d' }])
    expect(findings.every(f => f.severity === 'info')).toBe(true)
    expect(createMatcher(rules).match('/a')?.location).toBe('/d?x=1')
    expect(trace(createMatcher(rules), '/a').hops).toHaveLength(1)
  })
  it('leaves temporary chains alone but reports them', () => {
    const { rules, findings } = compileRedirects([{ from: '/a', to: '/b', status: 302 }, { from: '/b', to: '/c' }])
    expect(findings[0]?.code).toBe('redirect-chain')
    expect(rules[0]?.to).toBe('/b')
  })
})

describe('rule checks', () => {
  it('reports conflicts, duplicates and hidden pages', () => {
    expect(codes([{ from: '/a', to: '/b' }, { from: '/a/', to: '/c' }])).toEqual(['redirect-conflict'])
    expect(codes([{ from: '/a', to: '/b' }, { from: '/a', to: '/b' }])).toEqual(['redirect-duplicate'])
    expect(codes([{ from: '/a', to: '/b' }], { knownPaths: ['/a/', '/b'] })).toEqual(['redirect-hides-page'])
  })
  it('refuses unusable rules with a reason', () => {
    const bad = [{ from: '' }, { from: '/a' }, { from: '/a?x=1', to: '/b' }, { from: '/a/*/b', to: '/c' }, { from: '/**', to: '/x' }, { from: 'https://x.com/a', to: '/b' }, { from: '/a', to: '/b', status: 303 }, { from: '/a', to: '/b', status: 410 }, null]
    for (const rule of bad)
      expect(codes([rule as RedirectRuleInput]), JSON.stringify(rule)).toEqual(['redirect-invalid'])
  })
})

describe('pattern safety', () => {
  it.each(['/(a+)+b', '/(a*)*', '/(a|a)*b', '/(a|ab)+', '/(.*)*x', '/(a?){40}b', '/a.*b.*c.*d', '/(x)\\1', '/(?=a)b', '/(?<!a)b', '/((a{1,9}){1,9}){1,9}', '/é', '/(', `/${'a'.repeat(300)}`])('refuses %s', (source) => {
    expect(checkRegex(source).ok).toBe(false)
  })
  it.each(['/blog/(.*)', '/(\\d{4})/(\\d{2})/(.+)', '/p/(?:one|two)/(.*)', '/[^/]+/amp', '/a(?:-old)?', '/(?<slug>[a-z-]+)\\.html', '/[)(*]x', '/a\\)b', '/a{b}'])('accepts %s', (source) => {
    expect(checkRegex(source)).toEqual({ ok: true })
  })
  it('stays fast on hostile input for every accepted pattern', () => {
    const accepted = ['/.*a.*b', '/[a-z]*[a-z]*!', '/(?:a|b)?.*x', '/a?a?a?.*b']
    for (const source of accepted) {
      expect(checkRegex(source).ok, source).toBe(true)
      const matcher = createMatcher(compileRedirects([{ from: source, to: '/x', match: 'regex' }]).rules)
      const started = performance.now()
      matcher.match(`/${'a'.repeat(MAX_REGEX_PATH - 1)}`)
      matcher.match(`/${'a'.repeat(100_000)}`)
      expect(performance.now() - started, source).toBeLessThan(100)
    }
  })
  it('looks up 5,000 rules quickly', () => {
    const matcher = createMatcher(compileRedirects(Array.from({ length: 5000 }, (_, i) => ({ from: `/old-${i}`, to: `/new-${i}` }))).rules)
    const started = performance.now()
    for (let i = 0; i < 1000; i++) matcher.match(`/missing/${i}/deep/path`)
    expect(performance.now() - started).toBeLessThan(100)
  })
})

describe('cloudflare output', () => {
  const cf = (rules: RedirectRuleInput[], base?: string) => toCloudflareRedirects(compileRedirects(rules, { allowedHosts: ['x.com'] }).rules, base)
  it('writes both slash forms and splats, static first', () => {
    expect(cf([{ from: '/s/**', to: '/t/**' }, { from: '/a', to: '/b' }]).text).toBe('/a /b 301\n/a/ /b 301\n/s /t 301\n/s/* /t/:splat 301\n')
  })
  it('keeps what Cloudflare cannot do on the server', () => {
    const out = cf([{ from: '/g', status: 410 }, { from: '/r/(.*)', to: '/$1', match: 'regex' }, { from: '/q', to: '/z', query: 'drop' }])
    expect(out.text).toBe('')
    expect(out.leftover).toHaveLength(3)
  })
  it('does not let a prefix overtake a more specific rule left behind', () => {
    const out = cf([{ from: '/a/**', to: '/b/**' }, { from: '/a/gone', status: 410 }])
    expect(out.leftover.map(r => r.from).sort()).toEqual(['/a', '/a/gone'])
    expect(cf([{ from: '/a/**', to: '/b/**' }, { from: '/a', status: 410 }]).leftover).toHaveLength(2)
  })
  it('does not create a loop from a section that collapses into itself', () => {
    expect(cf([{ from: '/docs/**', to: '/docs' }]).text).toBe('')
    expect(cf([{ from: '/docs/**', to: '/docs/intro' }]).text).toBe('')
  })
  it('stays inside the static and dynamic limits', () => {
    const many = cf([...Array.from({ length: 1200 }, (_, i) => ({ from: `/e${i}`, to: '/x' })), ...Array.from({ length: 150 }, (_, i) => ({ from: `/p${i}/**`, to: '/y/**' }))])
    expect(many.static).toBeLessThanOrEqual(2000)
    expect(many.dynamic).toBeLessThanOrEqual(100)
    expect(many.leftover.length).toBeGreaterThan(0)
  })
  it('adds the base URL to internal addresses only', () => {
    expect(cf([{ from: '/a', to: '/b' }, { from: '/c', to: 'https://x.com/d' }], '/site/').text).toContain('/site/a /site/b 301')
    expect(cf([{ from: '/c', to: 'https://x.com/d' }], '/site/').text).toContain('/site/c https://x.com/d 301')
  })
})
