# Settings

All of them are optional. They go under `ultimateSeo` in `nuxt.config.ts`. The values shown are the defaults.

```ts
ultimateSeo: {
  enabled: true,
  failOnError: true, // stop the build on errors
  trailingSlash: 'ignore', // 'strip': /about/ -> /about. 'add': /about -> /about/

  redirects: {
    rules: [], // { from, to, status, match }
    csv: '', // Yoast or Rank Math export, or from,to,status
    allowedHosts: [], // other sites that rules may lead to
    cloudflare: true, // also write simple rules to _redirects
  },

  manifest: {
    enabled: true,
    file: 'seo-urls.json', // commit it
    autoRedirect: true, // redirect renamed Nuxt Content pages
    paths: {}, // { '/pages/**': '/**', '/snippets/**': false }
  },

  notFound: {
    enabled: true,
    maxEntries: 500,
    sampleRate: 1,
    storage: '', // a Nitro storage mount; empty keeps the log in memory
    flushSeconds: 60,
    ignore: ['/api/'],
  },

  crawlerGuard: {
    enabled: true, // stop the build when robots.txt blocks Googlebot
    paths: ['/'], // addresses Googlebot must be able to read
  },

  autoLink: { enabled: false, rules: [], maxPerPage: 3 },

  affiliateLinks: [], // your own hosts or paths: ['partner.example', '/go/']

  pinterest: {
    enabled: false,
    site: '', // read from your site settings when empty
    boards: [],
    fields: {}, // other front matter names
    utm: { source: 'pinterest', medium: 'organic' }, // or false
    verify: '',
    ledger: 'pinterest-pins.json', // commit it
    pinned: [], // other addresses that Pins lead to
    feeds: { enabled: false, from: '', path: '/pinterest', secondaryBoards: false },
  },

  devtools: true, // panel at /__ultimate-seo in nuxt dev. 'network' opens it to your phone
}
```

## Front matter

| Field | Use |
|---|---|
| `seoId` | A lasting name for the page, so that a rename can be followed |
| `draft: true`, `published: false` | Not public |
| `keyphrases` | Up to five, for content advice |
| `cornerstone: true` | One of your main articles |
| `autoLink: false` | No automatic links in this page |

Fields for Pins are in the [Pinterest guide](how-to/pinterest.md). Add any field you use to your collection schema.

## Files to commit

| File | Holds |
|---|---|
| `seo-urls.json` | Addresses that are live |
| `seo-baseline.json` | Problems you have accepted |
| `pinterest-pins.json` | Pins that are out |

## Environment

| Name | Use |
|---|---|
| `NUXT_ULTIMATE_SEO_TOKEN` | Opens the [404 log](how-to/404-log.md) |
| `CHROME_PATH` | Location of Chrome or Edge |
