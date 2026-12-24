import type { ModuleOptions } from '../../src/module'
import { expect, it } from 'vitest'

// "npm run typecheck" is what tests this file: a site may set any part of a group.
const partial: ModuleOptions = {
  manifest: { paths: { '/pages/**': '/**', '/snippets/**': false } },
  autoLink: { maxPerPage: 2 },
  redirects: { rules: [{ from: '/a', to: '/b' }] },
  pinterest: { enabled: true, utm: false, fields: { image: 'cover' }, feeds: { from: 'all' } },
}
// @ts-expect-error a date is text
const wrong: ModuleOptions = { pinterest: { feeds: { from: 5 } } }

it('accepts settings that fill in only part of a group', () => {
  expect(partial).not.toEqual(wrong)
})
