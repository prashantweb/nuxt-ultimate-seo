# Use it with Nuxt SEO

[Nuxt SEO](https://nuxtseo.com) is a set of modules that create SEO output. This module tests that output and adds what it leaves out.

| Job | Nuxt SEO | nuxt-ultimate-seo |
|---|---|---|
| Sitemap, robots.txt | Creates them | Checks them |
| Share images | Creates them | Checks size and whether they load |
| Schema | Writes it | Checks it, also against what readers see |
| Titles and canonical addresses | Sets defaults | Finds missing, double and conflicting ones |
| Broken links | Checks at build time | Checks the finished site, with images and headings |
| Release compared with the live site | | Yes |
| Rules with their sources | | Yes |
| Drafts in public files | | Yes |
| Renamed pages | | Redirects them |
| Pinterest boards and Pins | | Yes |

This is how I see it from their public documentation in December 2026. Please open an issue if a line is out of date.

## Install both

```ts
export default defineNuxtConfig({
  modules: ['nuxt-ultimate-seo', '@nuxtjs/seo', '@nuxt/content'],
  site: { url: 'https://your-site.com', name: 'Your site' },
  ultimateSeo: { trailingSlash: 'strip' },
})
```

Your address in `site.url` is used by both.

## Where they meet

- **Redirects:** both can redirect. If one address is in `ultimateSeo.redirects` and in `seo.redirects`, the build says so. Keep each address in one place.
- **Renamed pages:** automatic redirects step aside when `seo.redirects` already has the address.
- **robots.txt:** the build stops if the finished rules block Googlebot, whichever module wrote them. A site marked as staging is left alone.
