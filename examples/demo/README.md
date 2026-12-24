# Demo site

A small made-up coffee blog with planted mistakes. It needs Node and no packages.

```bash
node examples/demo/server.mjs
```

| Address | What it is |
|---|---|
| http://localhost:4801 | The "live" site |
| http://localhost:4802 | The "next" version, which would hurt it |

## 1. Test the live site

In a second window:

```bash
npx nuxt-ultimate-seo report http://localhost:4801
```

It should find:

- a page without a description,
- no site icon,
- a page that lets Google show no text, which also keeps it out of AI answers,
- articles without a main image,
- an affiliate link that is not marked, on a page without a disclosure,
- a link to a page that does not exist,
- a link that says only "click here".

## 2. Compare the versions

```bash
npx nuxt-ultimate-seo compare http://localhost:4802 http://localhost:4801
```

This must fail: one article is gone without a redirect, and another turned `noindex`.

Not installed? Use the [long command](../../README.md#try-it-in-one-minute) in place of `npx nuxt-ultimate-seo`.
