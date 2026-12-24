# Questions and limits

### Will this improve my ranking?

Nobody can promise that. It finds known problems and says where the rule is written. Good content still decides.

### Does it work for sites that are not made with Nuxt?

The commands do: `report`, `probe`, `crawlers`, `compare`, `hydrated`, `links`, `content`. Redirects, Pins and the development panel need Nuxt.

### Why is it not on npm?

It will be. Until then, install the file from [the latest release](https://github.com/prashantweb/nuxt-ultimate-seo/releases/latest).

### Does it send my data anywhere?

No. It has no account, no tracking and no server.

### Is it safe to run on a live site?

It only reads, with four requests at a time. A full report also opens a few pages in Chrome. Please test only sites you may test.

### My firewall blocks it

Your firewall may refuse unknown programs. Allow the agent name `nuxt-ultimate-seo-probe`, or test a preview.

### `crawlers` says Googlebot is refused. Is Google really locked out?

Not always. The command only uses Googlebot's name. A careful firewall refuses such copies and lets the real one in. URL Inspection in Search Console tells you for certain.

### A rule says NOT TESTED

The line below says what is missing: a browser, an https address, or your project folder.

### It is wrong about my page

That is the most useful thing you can tell us. [Report a false alarm](https://github.com/prashantweb/nuxt-ultimate-seo/issues/new/choose) with the finding's code and the page, if it is public.

### The build stops and I need to release now

`failOnError: false` turns errors into messages. Turn it back on afterwards.

## Limits

- Near-identical pages, disclosures and dates are found by their wording. Treat those results as questions.
- Speed checks read the page source and one visit in Chrome. Core Web Vitals in Search Console come from real visitors.
- Content advice is made for English.
- Schema checks cover common types. Use Google's Rich Results Test for a last look.
- `audit` sees prerendered pages only.
- Nuxt Content keeps only Latin letters in addresses. A file with a Hindi name, for example, loses its name; add `path: /guides/attar` to its front matter. The build warns about this.
- Pin checks follow Pinterest's published limits, read on 2026-12-23.
- Google and Pinterest change their rules. Each release notes what was read again.
