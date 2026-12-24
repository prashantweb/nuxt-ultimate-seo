# Keep drafts private

Nuxt Content publishes a data file with every page it knows, so that the browser can search it. Drafts are in there too, even when no page links to them.

```bash
npx nuxt build
npx nuxt-ultimate-seo leaks
```

It looks for your drafts in the data files, HTML, JSON and feeds of the build. You can also check the live site. Run it in the same folder after a build, because that is where the list of drafts is:

```bash
npx nuxt-ultimate-seo leaks https://your-site.com
```

A page counts as a draft when its front matter says `draft: true` or `published: false`.

## If it finds one

Leave the file out in `content.config.ts`:

```ts
source: { include: 'articles/*.md', exclude: ['articles/my-draft.md'] }
```

Then add `leaks` to your [release checks](release-checks.md).

It recognises a draft by its address, file name, or a sentence of 40 letters or more.
