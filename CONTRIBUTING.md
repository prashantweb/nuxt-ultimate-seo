# How to help

**The best help is a false alarm.** Run a report on your site, and tell us where it is wrong.

You do not need to write code. Clear sentences, missing sources and confusing guides are worth an issue too.

## Set up

You need Node 22.22.3+, 24.15+ or 26+, pnpm, and Chrome or Edge for the browser tests.

```bash
pnpm install
pnpm build
pnpm test        # fast
pnpm verify      # everything, a few minutes
pnpm benchmark   # planted faults
pnpm demo        # small site with mistakes, to try things on
```

## Add a check

1. **Find the rule.** Link the page by Google or Pinterest that says it. Without a source, it can only be editing advice.
2. **Plant the fault** in `test/benchmark/site.ts`, and a clean page that looks similar.
3. **Write the check** in `src/runtime/core`. Say what is wrong in one sentence, and how to fix it in another.
4. **Name it in `src/runtime/core/guide.ts`.** A test fails if a finding belongs to no rule.
5. Run `pnpm docs` and `pnpm benchmark --write`.

A check that is right nine times out of ten is not ready. People stop reading a list with false alarms.

## Where things are

| Folder | Holds |
|---|---|
| `src/module.ts` | The Nuxt module |
| `src/cli` | The commands |
| `src/runtime/core` | The checks. Plain functions, no network |
| `src/runtime/server` | Redirects, 404 log, feeds |
| `src/devtools` | The development panel |
| `test/unit`, `test/e2e` | Tests. The second kind builds real sites |
| `test/benchmark` | Planted faults and clean pages |

## Not planned

Ranking promises, scores without a source, tracking, or a copy of what Nuxt SEO already does well.
