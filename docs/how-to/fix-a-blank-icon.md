# Fix a blank favicon in Nuxt

Some Nuxt sites answer `/favicon.ico` with "200 OK, image/x-icon", but there is no picture inside.

## Check yours

```bash
curl -s https://your-site.com/favicon.ico | head -c 40
```

If it prints `data:image/gif;base64`, your site has no icon.

## Why it happens

Nitro, the server under Nuxt, answers this address by itself when your project has no icon file. It sends 78 characters of text, so that a missing icon does not fill the log with 404 errors. A checker that looks only at the status sees "200 OK" and moves on.

The Nuxt starter comes with `public/favicon.ico`. The blank answer appears when that file was removed or never made.

Seen with Nitro 2.14, December 2026.

## Fix it

1. Make a square PNG, 96 by 96 pixels or larger. [Google asks for a square of at least 8 pixels and recommends more than 48](https://developers.google.com/search/docs/appearance/favicon-in-search).
2. Save it as `public/icon.png`. A real `public/favicon.ico` helps older programs too.
3. Name it in the head of every page:

   ```ts
   // nuxt.config.ts
   export default defineNuxtConfig({
     app: { head: { link: [{ rel: 'icon', type: 'image/png', sizes: '96x96', href: '/icon.png' }] } },
   })
   ```

4. Build, put it online and check again:

   ```bash
   npx nuxt-ultimate-seo report https://your-site.com
   ```

   "The site icon fits Google's rules" should say PASS.

Google shows a new icon only after it has visited your home page again. That can take days or longer.
