# Redirects and moved pages

## Write rules

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['nuxt-ultimate-seo'],
  ultimateSeo: {
    trailingSlash: 'strip', // /about/ -> /about. Or 'add', or 'ignore'
    redirects: {
      allowedHosts: ['example.org'], // other sites you may send people to
      rules: [
        { from: '/old', to: '/new' }, // 301
        { from: '/sale', to: '/offers', status: 302 }, // for now
        { from: '/blog/**', to: '/articles/**' }, // a whole section
        { from: '/gone', status: 410 }, // removed on purpose
        { from: '/(\\d{4})/(.+)', to: '/articles/$2', match: 'regex' },
      ],
    },
  },
})
```

Status can be 301, 302, 307, 308, 410 or 451. 301 is the default.

## Use a list from Yoast or Rank Math

```ts
ultimateSeo: { redirects: { csv: 'redirects.csv' } }
```

A plain file with `from,to,status` works too. Check it first:

```bash
npx nuxt-ultimate-seo redirects redirects.csv
```

## What stops the build

- Loops, also through a section or a pattern.
- Two rules that disagree about one address.
- A target on another host that is not in `allowedHosts`.
- Patterns that could take very long, with lookaheads, backreferences or repeated groups.

Permanent chains (`/a` to `/b` to `/c`) are shortened, so visitors take one step.

## Rename pages without losing them

This needs Nuxt Content.

1. Build once and commit `seo-urls.json`. It lists the addresses that are live.
2. Add `seoId` to the front matter of pages you may rename. Any text that no other page has:

   ```yaml
   ---
   title: Grind sizes
   seoId: grind-guide
   ---
   ```

   Add it to your schema as well: `seoId: z.string().optional()`.
3. Rename the file and build. The old address now redirects to the new one.
4. Once that build is live, record it and commit the file:

   ```bash
   npx nuxt-ultimate-seo accept
   ```

Without a `seoId`, a renamed file is only reported as a likely move.

## Content files shown at another address

```ts
ultimateSeo: {
  manifest: { paths: { '/pages/**': '/**', '/snippets/**': false } },
}
```

`false` leaves files out that are not pages.

## On Cloudflare

Simple rules are also written to `_redirects`, so they run before the Worker starts. Turn this off with `redirects.cloudflare: false`.

With `trailingSlash: 'strip'`, Cloudflare answers prerendered pages at `/about/` with a 307 instead of a 301. That is its own behaviour.
