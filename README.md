# nuxt-ultimate-seo

**Nuxt SEO builds your SEO. This proves it works, before you deploy.**

Tests a Nuxt site against 33 written rules, nearly all from Google and Pinterest, names the source of each one, and stops a release that would remove pages from search. Free and MIT.

[![npm](https://img.shields.io/npm/v/nuxt-ultimate-seo)](https://www.npmjs.com/package/nuxt-ultimate-seo) [![Tests](https://github.com/prashantweb/nuxt-ultimate-seo/actions/workflows/test.yml/badge.svg)](https://github.com/prashantweb/nuxt-ultimate-seo/actions/workflows/test.yml)

[Try it](#try-it-in-one-minute) · [Guides](docs/README.md) · [How it works](docs/how-it-works.md) · [The 33 rules](docs/rules.md) · [Commands](docs/commands.md) · [Questions](docs/faq.md)

![A report: each rule with pass or improve, what was found, and a link to the page where Google wrote the rule](https://raw.githubusercontent.com/prashantweb/nuxt-ultimate-seo/main/docs/images/report.png)

## Try it in one minute

You need [Node](https://nodejs.org) 22.22.3+, 24.15+ or 26+. Nothing is installed in your project, and the site can be built with anything:

```bash
npx nuxt-ultimate-seo report https://your-site.com
```

It only reads pages, the way a browser would. Add `--html seo-report.html` for a page you can send to a client.

No site at hand? Clone this repository and run `node examples/demo/server.mjs`. It is a small coffee blog with planted mistakes. [See what it finds](examples/demo/README.md).

## Which mistakes it catches

- A new version that marks pages `noindex`, before it goes live.
- A renamed page without a redirect, or a redirect that loops.
- A draft that anyone can read in Nuxt Content's data file.
- `max-snippet:0`, which also keeps a page out of Google's AI answers.
- A `/favicon.ico` that answers "200 OK" but holds no picture. Nitro, the server under Nuxt, does this when a site has no icon.
- Affiliate links without `rel="sponsored"`, and dates or ratings that readers cannot see.
- Words that appear only after JavaScript, and pages wider than a phone.
- A Pin that would lead nowhere after you rename its article.

## Install in a Nuxt project

```bash
npm install -D nuxt-ultimate-seo
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['nuxt-ultimate-seo'],
})
```

Works with Nuxt 4.6.1 and later. Next: [getting started](docs/getting-started.md).

## Three commands to know

| Command | Question it answers |
|---|---|
| `report https://your-site.com` | Which written rules does my site pass, and what should I improve? |
| `compare <preview> <live>` | Would this release take pages out of search? |
| `ci <preview> --site <live>` | Is there a problem that was not there before? |

`compare` on the demo, where the new version loses one page and hides another:

```
ERROR release-lost: /grind-size-guide is live now, but the new version returns 404.
      Fix: Restore the page, or redirect its address.
ERROR release-noindex: /aeropress-basics would disappear from search: the new version marks it noindex.
      Fix: Remove noindex, unless this is intended.
```

[All 18 commands](docs/commands.md)

## How to

| I want to | Guide |
|---|---|
| Test a site that is already live | [Check a live site](docs/how-to/check-a-live-site.md) |
| Stop bad releases on GitHub | [Release checks](docs/how-to/release-checks.md) |
| Move or rename pages safely | [Redirects and moved pages](docs/how-to/redirects.md) |
| Use it together with Nuxt SEO | [With Nuxt SEO](docs/how-to/with-nuxt-seo.md) |
| Run a blog that lives on Pinterest | [Pinterest](docs/how-to/pinterest.md) |
| Leave WordPress | [Move from WordPress](docs/how-to/wordpress.md) |
| Keep drafts private | [Drafts](docs/how-to/drafts.md) |
| Improve articles and links | [Content and links](docs/how-to/content-and-links.md) |
| Find broken addresses people visit | [404 log](docs/how-to/404-log.md) |
| Fix a blank favicon in Nuxt | [Blank icon](docs/how-to/fix-a-blank-icon.md) |
| Let an AI assistant read the checks | [AI assistants](docs/how-to/ai-assistants.md) |

## Does it replace Nuxt SEO?

No. [Nuxt SEO](https://nuxtseo.com) creates your sitemap, robots.txt, share images and schema, and I recommend it. This module checks the result, protects your addresses, and adds Pinterest tools. [How to use both](docs/how-to/with-nuxt-seo.md).

## How far to trust it

- **Tested on planted faults:** 62 of 62 found, with no false alarm on 29 clean pages. We chose those faults, so read it as a promise not to slip back. [See the list](docs/ACCURACY.md) or run `pnpm benchmark`.
- **It says what it did not test**, and what only you can judge.
- **It adds no JavaScript** to your pages.
- **It is new.** It has run on one live site and several test sites so far. If it is wrong about yours, please [report the false alarm](https://github.com/prashantweb/nuxt-ultimate-seo/issues/new/choose). Those come first.
- **Passing every rule does not promise a ranking.** It means none of these known problems is in the way.

## Development panel

Run `nuxt dev` and open `/__ultimate-seo`, or the SEO tab in Nuxt DevTools. It is never part of a build.

![The panel on a phone: problems, one page as search engines read it, and Pins](https://raw.githubusercontent.com/prashantweb/nuxt-ultimate-seo/main/docs/images/panel.png)

## Contribute

A false alarm, a missed fault or an unclear sentence are all good first issues. [How to help](CONTRIBUTING.md).

If this saved you from a bad release, a star helps other Nuxt developers find it.

## License

[MIT](LICENSE). Not affiliated with Nuxt, Nuxt SEO, Google or Pinterest.
