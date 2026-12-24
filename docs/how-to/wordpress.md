# Move from WordPress

1. In WordPress, open Tools > Export > All content, and download the file.
2. Look at the plan. Nothing is written yet:

   ```bash
   npx nuxt-ultimate-seo import-wp export.xml
   ```

3. Create the files:

   ```bash
   npx nuxt-ultimate-seo import-wp export.xml --write
   ```

You get Markdown files for Nuxt Content, with titles, descriptions, dates and the Yoast or Rank Math data. Redirects from the old addresses are in `wordpress-redirects.csv`. Use them:

```ts
ultimateSeo: { redirects: { csv: 'wordpress-redirects.csv' } }
```

| Add | Effect |
|---|---|
| `--posts articles` | Posts live under `/articles/` (the default). |
| `--pages info` | Pages live under `/info/`. By default they keep the root. |
| `--out content` | Folder for the files. |
| `--force` | Replaces files that already exist. |

## By hand

- **Images** stay on the old site. The report lists them. Copy them before you switch it off.
- **Shortcodes** need replacing. The report lists those too.
- **Comments, forms and shops** are not moved.

## Before you switch

```bash
npx nuxt-ultimate-seo compare http://localhost:3000 https://your-old-site.com
```

It lists every page of the old site that the new one does not have or redirect.
