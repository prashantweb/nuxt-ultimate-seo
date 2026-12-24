# Improve content and links

This is editing advice. It is not a ranking signal and never fails a build.

## Articles

```bash
npx nuxt-ultimate-seo content https://your-site.com
npx nuxt-ultimate-seo content https://your-site.com --page /grind-sizes
```

It looks at keyphrases, sentence length, structure and evidence. Name up to five keyphrases in the front matter:

```yaml
keyphrases: [grind size, coffee grinder]
cornerstone: true # one of your main articles
```

The advice is made for English. Other languages get fewer checks.

## Links

```bash
npx nuxt-ultimate-seo links https://your-site.com
```

You see how many clicks each page is from the home page, pages without links, vague link words, and suggestions for new links.

## Turn words into links

```ts
ultimateSeo: {
  autoLink: {
    enabled: true,
    maxPerPage: 3,
    rules: [{ phrase: ['grind size', 'grind sizes'], to: '/grind-sizes' }],
  },
}
```

This needs Nuxt Content, with `nuxt-ultimate-seo` listed before it. Each target is linked once per page. Headings, code, components and existing links are left alone. Switch it off for one page with `autoLink: false`.

## Search Console

Export Pages or Queries under Performance, then:

```bash
npx nuxt-ultimate-seo search-console Pages.csv
```

It points out pages that are seen often and clicked rarely, and pages just below the first results. An export holds at most 1,000 rows and does not say which search led to which page.
