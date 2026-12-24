# Stop bad releases

Two checks for every pull request:

- **`ci`** fails when there is a problem that was not there before.
- **`compare`** fails when pages that are live now would vanish from search.

## 1. Accept today's problems

Start your built site and run:

```bash
npx nuxt build
node .output/server/index.mjs
```

```bash
# in a second window
npx nuxt-ultimate-seo ci http://localhost:3000 --site https://your-site.com --update
```

Commit `seo-baseline.json`. From now on only new problems fail, so an old site can start today.

## 2. Add the workflow

```yaml
# .github/workflows/seo.yml
name: SEO checks
on: pull_request
permissions:
  contents: read
jobs:
  seo:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with: { node-version: 24, cache: npm }
      - run: npm ci
      - run: npx nuxt build
      - run: npx nuxt-ultimate-seo leaks
      - name: Start the site
        run: |
          node .output/server/index.mjs > server.log 2>&1 &
          for i in $(seq 60); do curl -sf -o /dev/null http://localhost:3000/ && exit 0; sleep 1; done
          cat server.log; exit 1
      - run: npx nuxt-ultimate-seo ci http://localhost:3000 --site https://your-site.com
      - run: npx nuxt-ultimate-seo compare http://localhost:3000 https://your-site.com
```

Problems show up beside the run on GitHub.

**Cloudflare Pages:** build as usual and start it with
`npx wrangler pages dev dist --port 3000 --ip 127.0.0.1 > server.log 2>&1 &`. Use `leaks dist`.

**Static sites:** run `npx nuxt generate`, then `npx nuxt-ultimate-seo ci .output/public --site https://your-site.com`.

**Preview addresses:** you can also point both commands at a preview: `compare https://my-branch.example.pages.dev https://your-site.com`.

## When it fails

| Message | What to do |
|---|---|
| `release-lost` | Restore the page or [redirect its address](redirects.md). |
| `release-noindex` | Remove `noindex`, unless you mean it. |
| `release-text` | The text probably no longer loads on the server. |
| A new finding you accept | Run `ci ... --update` and commit the file. |
| `start-unavailable` | The site did not open. A check that could not finish always fails. |

`--strict` also fails on new warnings.

## Try it first

```bash
node examples/demo/server.mjs
npx nuxt-ultimate-seo compare http://localhost:4802 http://localhost:4801
```
