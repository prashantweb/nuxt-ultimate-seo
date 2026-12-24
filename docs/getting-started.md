# Getting started

## 1. Install

```bash
npm install -D https://github.com/prashantweb/nuxt-ultimate-seo/releases/download/v0.7.2/nuxt-ultimate-seo-0.7.2.tgz
```

`pnpm add -D` and `yarn add -D` take the same address. You need Nuxt 4.6.1 or later and Node 22.22.3+, 24.15+ or 26+.

## 2. Add the module

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['nuxt-ultimate-seo', '@nuxtjs/seo', '@nuxt/content'],
  ultimateSeo: {
    trailingSlash: 'strip', // /about/ leads to /about
  },
})
```

`@nuxtjs/seo` and `@nuxt/content` are optional. If you use Nuxt Content, list `nuxt-ultimate-seo` before it.

## 3. Build

```bash
npx nuxt build
```

The module now:

- checks your redirects and stops the build on loops and conflicts,
- stops the build if robots.txt blocks Googlebot,
- with Nuxt Content, writes `seo-urls.json`, the list of your live addresses. Commit this file. It is how the module notices a renamed page.

## 4. Test the result

```bash
npx nuxt-ultimate-seo report https://your-site.com
```

Each rule gets one of four answers:

| Answer | Meaning |
|---|---|
| PASS | Nothing found that breaks this rule. |
| IMPROVE | Worth changing. |
| FIX | Something is broken, for example a page that does not open. |
| NOT TESTED | It could not be checked here. The next line says what is missing. |

The report ends with questions that only you can answer, such as "Would you click this title?".

## 5. Protect the next release

Add the [release check](how-to/release-checks.md) to GitHub. It takes about five minutes.

## What to do first with a long list

1. Everything marked FIX.
2. Pages that Google cannot read: `noindex`, blocked, 404.
3. Titles and descriptions of the pages that already get visitors.
4. Images and speed.
5. The rest, when you edit a page anyway.
