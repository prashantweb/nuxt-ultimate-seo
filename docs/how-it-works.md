# How it works

There are two parts. You can use either one alone.

- **The commands** look at a finished site from outside, like a search engine does.
- **The module** runs inside your Nuxt build and server. It handles redirects and guards the build.

```mermaid
flowchart LR
  A[nuxt build] -->|loops, conflicts,<br>blocked Googlebot| X[Build stops]
  A --> B[Preview]
  B --> C{compare and ci}
  C -->|page lost, noindex,<br>new error| X2[Release stops]
  C -->|fine| D[Live site]
  D --> E[report]
  E --> F[33 rules, each<br>with its source]
```

## What `report` does

1. **Reads the site.** It opens robots.txt and the sitemap, then every page in it, and pages those link to. At most 200, unless you say otherwise. Areas that robots.txt closes to Googlebot are left alone. Four pages are read at a time.
2. **Follows what the pages point to:** links inside the site, its own images and the site icon.
3. **Asks again as crawlers.** It requests a few pages under the names of Googlebot, Bingbot, Pinterestbot and AI search bots, to see whether a firewall refuses them or shows them something else.
4. **Opens pages in Chrome or Edge** at phone size, if one is installed. It compares the server's HTML with what appears on the screen.
5. **Sorts the findings under 33 rules** and marks each rule as passed, to improve, to fix or not tested.

It sends only GET requests, fills in no forms and changes nothing.

## Where the rules come from

Each finding says what it rests on:

| Label | Meaning |
|---|---|
| From Google's documentation | Google wrote it down. The report links to the page. |
| From Pinterest's help pages | Pinterest wrote it down. |
| Technical | It follows from how the web works, such as a redirect loop. |
| Editing advice | Useful for readers. Not a ranking signal, and it never fails a build. |

See [all rules with their sources](rules.md).

## How `compare` decides

It reads both versions and matches pages by address. A release fails when a live page

- returns 404 or an error and has no redirect,
- turns `noindex`,
- may no longer show any text in search results,
- has no title any more,
- or loses more than 70% of its text.

Smaller changes are listed so that you can see them, but they do not fail the release: new titles and descriptions, another canonical address, missing schema, a lost share image, some lost text.

## How `ci` tells old problems from new ones

The first time, you accept today's problems with `--update`. They are saved in `seo-baseline.json`. After that, only a problem that is not in the file fails. A check that could not finish always fails, because silence is not a pass.

## How redirects run

At build time every rule is checked: loops, chains, two rules for one address, slow patterns, and targets on hosts you did not list. Permanent chains are shortened to one step.

On the server, a small middleware answers before Nuxt renders. On Cloudflare Pages, simple rules also go into `_redirects`, so they run before the Worker starts.

## How renamed pages are noticed

`seo-urls.json` lists every address that is live, with the file behind it. When the next build finds the same document at a new address, it adds a permanent redirect from the old one. A `seoId` in the front matter makes this certain; without it, a rename is only reported.

## What visitors get

No JavaScript is added to your pages. The development panel exists only in `nuxt dev`.

## What leaves your computer

Requests to the site you name. When pages are opened in Chrome, the browser also loads whatever those pages load, as it would for any visitor. There is no account, no tracking and no server of ours.
