# Pinterest

For blogs that get their readers from Pinterest. Everything here is off until you turn it on, and nothing is posted by itself.

## Turn it on

```ts
ultimateSeo: {
  pinterest: {
    enabled: true,
    site: 'https://your-site.com', // not needed when your site settings have it
    boards: ['Coffee Basics', 'Brewing Gear'], // catches typos
    verify: '', // code or tag from Pinterest's "claim your website" page
  },
}
```

## Describe a Pin

```yaml
---
title: Grind sizes
date: 2026-12-24
pinImage: /images/grind-pin.jpg # 1000 x 1500, JPEG or PNG
pinTitle: Coffee grind sizes # up to 100 characters
pinDescription: Sea salt, sand or flour? # up to 500 characters
targetBoard: Coffee Basics
pins: # optional: more designs for the same page
  - image: /images/grind-pin-2.jpg
    title: Grind sizes for a French press
---
```

Other field names can be set in `pinterest.fields`. Add the fields to your collection schema.

## Check Pins

```bash
npx nuxt build
npx nuxt-ultimate-seo pins https://your-site.com
```

It looks at size and shape of the image, text length, unknown boards, whether Pinterest may read the page, and whether the page a Pin leads to still opens.

## Publish through a feed

```ts
pinterest: { enabled: true, feeds: { enabled: true, from: '2026-12-24' } }
```

Each board gets `/pinterest/<board>.xml`. In Pinterest, open Settings, then "Bulk create Pins", connect the feed and choose its board. Pinterest starts with the oldest item, so `from` keeps your archive from flooding a board.

Give pages a `seoId`, so that a renamed page is not pinned twice.

## Or plan an upload file

```bash
npx nuxt-ultimate-seo pins-csv --times 18:00,01:00           # show the plan
npx nuxt-ultimate-seo pins-csv --times 18:00,01:00 --write   # write pinterest-upload.csv
```

It plans up to 30 days, leaves days between Pins for one page, and records them in `pinterest-pins.json`. Commit that file. If Pinterest rejects an upload, remove those lines and export again.

## Pins you already made by hand

```bash
npx nuxt-ultimate-seo pins-done --before 2026-12-01
npx nuxt-ultimate-seo pins-done --page /grind-sizes
```

They are left out of feeds and upload files.

## Pins keep working

The build stops when a page that was exported as a Pin disappears without a redirect. Add other addresses that Pins use with `pinterest.pinned`.

## A save button without Pinterest's script

```vue
<PinSaveLink url="https://your-site.com/grind-sizes" media="https://your-site.com/images/grind-pin.jpg" description="Coffee grind sizes" />
```

No tool can tell how a Pin will perform. These checks only make sure that it can.
