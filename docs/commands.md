# Commands

Run any of them with `npx nuxt-ultimate-seo <command>`. They exit with code 1 when they find an error, and with 0 otherwise. This page is made from the code with `pnpm docs`.

## audit

Check the prerendered pages of a build.

| Setting | What it does |
|---|---|
| `DIR` | Folder with the built pages (Default: .output/public) |
| `--site=<site>` | Public address, for example https://example.com (Required) |
| `--json` | Print JSON (Default: false) |

## probe

Check a live site, read-only.

| Setting | What it does |
|---|---|
| `URL` | Site address (Required) |
| `--max=<max>` | Most pages to read (Default: 200) |
| `--site=<site>` | Public address, when checking a preview or local copy |
| `--json` | Print JSON (Default: false) |

## links

Show how pages link to each other, with suggestions.

| Setting | What it does |
|---|---|
| `TARGET` | Build folder or live address (Default: .output/public) |
| `--cwd=<cwd>` | Project folder (Default: .) |
| `--json` | Print JSON (Default: false) |
| `--max=<max>` | Most suggestions to show (Default: 20) |

## content

Score page content as an editing aid.

| Setting | What it does |
|---|---|
| `TARGET` | Build folder or live address (Default: .output/public) |
| `--cwd=<cwd>` | Project folder (Default: .) |
| `--json` | Print JSON (Default: false) |
| `--page=<page>` | Check one page only, for example /about |

## ci

Run every check and fail only on new errors.

| Setting | What it does |
|---|---|
| `TARGET` | Build folder or live address (Default: .output/public) |
| `--cwd=<cwd>` | Project folder (Default: .) |
| `--json` | Print JSON (Default: false) |
| `--site=<site>` | Public address of the site |
| `--max=<max>` | Most pages to read from a live address (Default: 200) |
| `--baseline=<baseline>` | File with the problems you already know (Default: seo-baseline.json) |
| `--update` | Accept today's problems as known (Default: false) |
| `--strict` | Also fail on new warnings (Default: false) |

## leaks

Look for drafts in what the public can read.

| Setting | What it does |
|---|---|
| `TARGET` | Build folder or live address (Default: .output/public) |
| `--cwd=<cwd>` | Project folder (Default: .) |
| `--json` | Print JSON (Default: false) |

## hydrated

Compare what the server sends with what a browser shows.

| Setting | What it does |
|---|---|
| `URL` | Site address (Required) |
| `--max=<max>` | Most pages to open (Default: 10) |
| `--site=<site>` | Public address, when checking a preview or local copy |
| `--browser=<browser>` | Location of Chrome or Edge |
| `--json` | Print JSON (Default: false) |

## crawlers

Ask for pages under the names of Google, Bing, Pinterest and AI search crawlers.

| Setting | What it does |
|---|---|
| `URL` | Site address (Required) |
| `--json` | Print JSON (Default: false) |

## compare

Show what a new version would change for search, before it goes live.

| Setting | What it does |
|---|---|
| `NEXT` | Address of the new version (preview or local copy) (Required) |
| `LIVE` | Address of the live site (Required) |
| `--max=<max>` | Most pages to read on each side (Default: 500) |
| `--json` | Print JSON (Default: false) |

## report

Test a site against the written rules of Google and Pinterest, one by one.

| Setting | What it does |
|---|---|
| `URL` | Site address (Required) |
| `--cwd=<cwd>` | Project folder (Default: .) |
| `--json` | Print JSON (Default: false) |
| `--site=<site>` | Public address, when checking a preview or local copy |
| `--max=<max>` | Most pages to read (Default: 200) |
| `--rendered=<rendered>` | Pages to open in a browser, 0 to skip (Default: 10) |
| `--browser=<browser>` | Location of Chrome or Edge |
| `--html=<html>` | Write the report to this file, for example seo-report.html |

## search-console

Find pages and searches worth improving in a Search Console export.

| Setting | What it does |
|---|---|
| `FILE` | Pages.csv or Queries.csv from Performance > Export (Required) |
| `--minimum=<minimum>` | Fewest views a row needs to count (Default: 100) |
| `--json` | Print JSON (Default: false) |

## mcp

Let an AI assistant read SEO checks for one site (MCP over stdio).

| Setting | What it does |
|---|---|
| `URL` | The only site it may read (Required) |
| `--max=<max>` | Most pages to read (Default: 200) |

## pins-done

Record Pins that are already on Pinterest, so they are not published again.

| Setting | What it does |
|---|---|
| `--cwd=<cwd>` | Project folder (Default: .) |
| `--page=<page>` | One page, for example /articles/vanilla |
| `--before=<before>` | All pages dated before this day, YYYY-MM-DD |

## pins

Check Pins, their images and their pages on a live or local site.

| Setting | What it does |
|---|---|
| `URL` | Site address (Required) |
| `--cwd=<cwd>` | Project folder (Default: .) |
| `--json` | Print JSON (Default: false) |

## pins-csv

Plan Pins and write a file for Pinterest's bulk upload.

| Setting | What it does |
|---|---|
| `--cwd=<cwd>` | Project folder (Default: .) |
| `--json` | Print JSON (Default: false) |
| `--start=<start>` | First day, YYYY-MM-DD (default: tomorrow) |
| `--days=<days>` | Days to plan, at most 30 (Default: 30) |
| `--times=<times>` | Posting times in UTC, separated by commas (Default: 18:00) |
| `--gap=<gap>` | Days before the same page is pinned again (Default: 7) |
| `--out=<out>` | File to write (Default: pinterest-upload.csv) |
| `--write` | Write the file and record its Pins. Without it, only the plan is shown (Default: false) |

## import-wp

Turn a WordPress export into Nuxt Content files.

| Setting | What it does |
|---|---|
| `FILE` | WordPress export (.xml) (Required) |
| `--out=<out>` | Content folder (Default: content) |
| `--posts=<posts>` | Address folder for posts (Default: articles) |
| `--pages=<pages>` | Address folder for pages |
| `--write` | Write the files. Without it, only a report is shown (Default: false) |
| `--force` | Replace files that already exist (Default: false) |

## redirects

Check a redirect CSV before using it.

| Setting | What it does |
|---|---|
| `FILE` | CSV file (Required) |
| `--hosts=<hosts>` | Other hosts to allow, separated by commas |
| `--json` | Print JSON (Default: false) |

## accept

Record the URLs of the build that just went live.

| Setting | What it does |
|---|---|
| `--cwd=<cwd>` | Project folder (Default: .) |
