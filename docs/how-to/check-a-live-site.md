# Check a live site

Works for any public site, also one that was not built with Nuxt.

```bash
npx nuxt-ultimate-seo report https://your-site.com
```

Not installed? Use the [long command](../../README.md#try-it-in-one-minute).

## Useful choices

| Add | Effect |
|---|---|
| `--html seo-report.html` | Writes a page you can mail or print. |
| `--max 500` | Reads up to 500 pages instead of 200. |
| `--rendered 30` | Opens 30 pages in Chrome instead of 10. `0` skips the browser. |
| `--browser "C:\path\to\chrome.exe"` | Uses this browser. |
| `--json` | Prints JSON for your own tools. |

## Only one part of it

```bash
npx nuxt-ultimate-seo probe https://your-site.com      # pages, links, images, sitemap, robots.txt
npx nuxt-ultimate-seo crawlers https://your-site.com   # are Google, Bing, Pinterest and AI bots let in?
npx nuxt-ultimate-seo hydrated https://your-site.com   # server's HTML against what Chrome shows
```

## A site under a path

Include the path: `report https://example.com/shop`. Only pages below it are read.

## A preview or a copy on your computer

Name the public address, so that canonical addresses are read correctly:

```bash
npx nuxt-ultimate-seo probe http://localhost:3000 --site https://your-site.com
```

`probe`, `links` and `content` recognise Cloudflare, Vercel and Netlify previews by themselves.

## A report every Monday

```yaml
# .github/workflows/seo-report.yml
name: SEO report
on:
  workflow_dispatch:
  schedule:
    - cron: '17 4 * * 1' # Mondays, 04:17 UTC
permissions:
  contents: read
jobs:
  report:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with: { node-version: 24, cache: npm }
      - run: npm ci
      - run: npx nuxt-ultimate-seo report https://your-site.com --rendered 30 --html seo-report.html
      - uses: actions/upload-artifact@v4
        if: always()
        with: { name: seo-report, path: seo-report.html }
```

The file is under Actions, in the run, at "Artifacts".

## Built pages, before they are online

```bash
npx nuxt generate
npx nuxt-ultimate-seo audit --site https://your-site.com
```

`audit` reads prerendered files only. For pages made on request, start the site and use `probe`.
