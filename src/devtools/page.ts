/** The whole panel: one file, no outside requests. Every value is written as text, never as HTML. */
export const page = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SEO panel</title>
<style>
:root { color-scheme: light dark; --bg: #fff; --side: #f6f7f7; --text: #1b2321; --soft: #5b6764; --line: #dfe4e2; --accent: #0b7a5c; --error: #b3261e; --warn: #8a5a00; --good: #0b7a5c; }
@media (prefers-color-scheme: dark) { :root { --bg: #151918; --side: #1c2120; --text: #e7ecea; --soft: #9caaa6; --line: #2d3533; --accent: #4fc79f; --error: #ff9a91; --warn: #e8bb62; --good: #4fc79f; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.5 system-ui, sans-serif; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; padding: 8px 16px; background: var(--side); border-bottom: 1px solid var(--line); position: sticky; top: 0; z-index: 1; }
h1 { font-size: 14px; margin: 0; }
h2 { font-size: 15px; margin: 24px 0 8px; }
h2:first-child { margin-top: 0; }
nav { display: flex; flex-wrap: wrap; gap: 4px; }
button, input, select { font: inherit; color: inherit; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: 6px 10px; min-height: 34px; max-width: 100%; }
button { cursor: pointer; }
button:hover { border-color: var(--accent); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
nav button { border-color: transparent; background: none; }
nav button[aria-selected=true] { background: var(--bg); border-color: var(--line); color: var(--accent); font-weight: 600; }
main { padding: 16px; max-width: 1000px; }
p { margin: 0 0 8px; max-width: 75ch; }
.soft { color: var(--soft); }
form { display: flex; flex-wrap: wrap; gap: 8px; align-items: end; margin: 0 0 16px; }
.preview + p { margin-top: 8px; }
label { display: grid; gap: 4px; font-size: 12px; color: var(--soft); flex: 0 1 380px; min-width: 0; }
label input { color: var(--text); font-size: 14px; width: 100%; }
ul { list-style: none; margin: 0; padding: 0; }
li.row { padding: 10px 0; border-bottom: 1px solid var(--line); display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: 2px 12px; }
li.row > * { grid-column: 2; overflow-wrap: anywhere; }
li.row > .tag { grid-column: 1; }
.tag { font-size: 12px; font-weight: 600; padding-top: 1px; }
.error { color: var(--error); } .warn { color: var(--warn); } .info { color: var(--soft); } .good { color: var(--good); } .improve { color: var(--warn); } .poor { color: var(--error); }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 8px 12px 8px 0; border-bottom: 1px solid var(--line); vertical-align: top; overflow-wrap: anywhere; }
th { font-size: 12px; color: var(--soft); font-weight: 600; white-space: nowrap; }
td button { padding: 2px 8px; min-height: 28px; }
dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 16px; margin: 0; }
dt { color: var(--soft); } dd { margin: 0; overflow-wrap: anywhere; }
.preview { border: 1px solid var(--line); border-radius: 8px; padding: 12px 16px; max-width: 620px; }
.preview b { display: block; font-size: 18px; font-weight: 500; color: var(--accent); overflow-wrap: anywhere; }
.pins { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 16px; }
.pins img { width: 100%; aspect-ratio: 2 / 3; object-fit: cover; border-radius: 8px; background: var(--side); display: block; }
.pins li { overflow-wrap: anywhere; }
@media (max-width: 640px) { h1 { flex: 1; } nav { order: 1; width: 100%; flex-wrap: nowrap; overflow-x: auto; } nav button { white-space: nowrap; } }
@media (max-width: 520px) { li.row { grid-template-columns: minmax(0, 1fr); } li.row > *, li.row > .tag { grid-column: 1; } dl { grid-template-columns: minmax(0, 1fr); } dd { margin-bottom: 6px; } }
</style>
</head>
<body>
<header><h1>SEO panel</h1><nav role="tablist" aria-label="Sections"></nav><button id="again" type="button">Check again</button></header>
<main id="view" role="tabpanel" tabindex="-1" aria-live="polite"><p>Loading…</p></main>
<script>
'use strict'
const nav = document.querySelector('nav')
const view = document.getElementById('view')
const here = location.pathname.replace(/\/+$/, '')
let data
let current = 'problems'
let path = '/'

function el(tag, props, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props || {})) {
    if (key === 'on')
      for (const [name, fn] of Object.entries(value)) node.addEventListener(name, fn)
    else if (key === 'class') node.className = value
    else if (value !== undefined) node.setAttribute(key, value)
  }
  node.append(...children.flat().filter(c => c !== undefined && c !== null && c !== ''))
  return node
}
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's')
const NAMES = { error: 'Error', warn: 'Warning', info: 'Note', good: 'Good', improve: 'Improve', poor: 'Fix' }
const BASIS = { 'google-documented': 'From Google\'s documentation', 'pinterest-documented': 'From Pinterest\'s help pages', heuristic: 'Editing advice, not a ranking signal', experimental: 'Experimental', technical: 'Technical check' }
const row = (kind, ...body) => el('li', { class: 'row' }, el('span', { class: 'tag ' + kind }, NAMES[kind]), ...body)
const problem = f => row(f.severity, el('span', {}, f.message), f.fix ? el('span', { class: 'soft' }, f.fix) : '', el('span', { class: 'soft' }, BASIS[f.evidence] || f.evidence))
const table = (heads, rows) => el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, heads.map(h => el('th', { scope: 'col' }, h)))), el('tbody', {}, rows)))
async function ask(url, options) {
  const reply = await fetch(url, options)
  if (!reply.ok) throw new Error(reply.statusText || 'The server answered ' + reply.status)
  return reply.json()
}

const sections = {
  problems: ['Problems', () => {
    const list = data.findings
    const errors = list.filter(f => f.severity === 'error').length
    return [
      el('p', { class: 'soft' }, list.length ? (errors ? plural(errors, 'error') + ' would stop a build. ' : 'Nothing here would stop a build. ') + 'Found in your content, redirects and settings.' : ''),
      list.length ? el('ul', {}, list.map(problem)) : el('p', {}, 'No problems in your content, redirects and settings. Open "One page" to check a page as visitors get it.'),
    ]
  }],
  page: ['One page', () => {
    const input = el('input', { name: 'path', value: path, list: 'paths', autocomplete: 'off', required: '' })
    const out = el('div', {})
    const show = async () => {
      path = input.value.trim().startsWith('/') ? input.value.trim() : '/' + input.value.trim()
      input.value = path
      out.replaceChildren(el('p', {}, 'Reading ' + path + '…'))
      try {
        const base = data.base.replace(/\/$/, '')
        const url = new URL(path, location.origin)
        if (url.origin !== location.origin) throw new Error('That address is not on this site')
        const reply = await fetch(base + url.pathname + url.search, { headers: { accept: 'text/html' } })
        const type = reply.headers.get('content-type') || ''
        if (!reply.ok) throw new Error(path + ' returns ' + reply.status)
        if (!type.includes('html')) throw new Error(path + ' is not a page. It is sent as ' + (type || 'an unknown type'))
        const info = await ask(here + '/inspect?' + new URLSearchParams({ path: url.pathname + url.search, origin: location.origin }), { method: 'POST', body: await reply.text() })
        out.replaceChildren(...report(info, reply.redirected ? new URL(reply.url).pathname : ''))
      }
      catch (error) {
        out.replaceChildren(el('p', { class: 'error' }, error.message + '.'))
      }
    }
    queueMicrotask(show)
    return [
      el('form', { on: { submit: (e) => { e.preventDefault(); show() } } }, el('label', {}, 'Address on this site', input), el('button', { type: 'submit' }, 'Check page')),
      el('datalist', { id: 'paths' }, data.pages.map(p => el('option', { value: p.path }, p.title))),
      out,
    ]
  }],
  addresses: ['Addresses', () => {
    const input = el('input', { name: 'from', placeholder: '/old-address', autocomplete: 'off', required: '' })
    const out = el('div', { role: 'status' })
    const test = async (e) => {
      e.preventDefault()
      try {
        const { hops, loop } = await ask(here + '/trace?' + new URLSearchParams({ path: input.value.trim() }))
        const known = data.pages.some(p => p.path === input.value.trim())
        out.replaceChildren(hops.length ? el('ul', {}, hops.map(h => el('li', {}, h.status + (h.to ? ' to ' + h.to : ' (gone)') + ', by the rule for ' + h.rule)), loop ? el('li', { class: 'error' }, 'This goes round in a circle.') : '') : el('p', {}, known ? 'No redirect: this is one of your pages.' : 'No redirect rule matches this address.'))
      }
      catch (error) { out.replaceChildren(el('p', { class: 'error' }, error.message + '.')) }
    }
    return [
      el('h2', {}, 'Test a redirect'),
      el('form', { on: { submit: test } }, el('label', {}, 'Address', input), el('button', { type: 'submit' }, 'Follow it')),
      out,
      el('h2', {}, plural(data.rules.length, 'redirect rule')),
      data.rules.length ? table(['From', 'To', 'Status'], data.rules.map(r => el('tr', {}, el('td', {}, r.from + (r.match === 'prefix' ? '/**' : '')), el('td', {}, r.to ? r.to + (r.keepRest ? '/**' : '') : '(gone)'), el('td', {}, String(r.status))))) : el('p', { class: 'soft' }, 'Add rules in ultimateSeo.redirects.rules, or import a CSV file.'),
      el('h2', {}, plural(data.pages.length, 'content page')),
      data.pages.length ? table(['Address', 'Title', 'File', ''], data.pages.map(p => el('tr', {}, el('td', {}, p.path + (p.pinned ? ' (has Pins)' : '')), el('td', {}, p.title), el('td', { class: 'soft' }, p.file), el('td', {}, el('button', { type: 'button', on: { click: () => { path = p.path; open('page') } } }, 'Check'))))) : el('p', { class: 'soft' }, 'No pages from Nuxt Content were found.'),
    ]
  }],
  pins: ['Pinterest', () => {
    const p = data.pinterest
    if (!p) return [el('p', {}, 'Pinterest features are off. Set ultimateSeo.pinterest.enabled to true to use them.')]
    const local = src => src.startsWith('/') ? data.base.replace(/\/$/, '') + src : src
    const withPin = p.pins.filter(x => x.main)
    const without = p.pins.filter(x => !x.main && x.date)
    return [
      el('h2', {}, 'Board feeds'),
      p.feeds.length ? table(['Board', 'Waiting', 'Feed address'], p.feeds.map(f => el('tr', {}, el('td', {}, f.board), el('td', {}, String(f.count)), el('td', {}, f.url)))) : el('p', { class: 'soft' }, 'Feeds are off.'),
      el('h2', {}, plural(withPin.length, 'page') + ' with a Pin'),
      el('ul', { class: 'pins' }, withPin.map(x => el('li', {}, el('img', { src: local(x.main.image), alt: '', loading: 'lazy' }), el('div', {}, x.main.title), el('div', { class: 'soft' }, x.main.board || 'No board'), el('div', { class: 'soft' }, p.published.includes(x.id) ? 'Already on Pinterest' : 'Not published yet')))),
      without.length ? el('h2', {}, plural(without.length, 'page') + ' without a Pin image') : '',
      without.length ? el('ul', {}, without.map(x => el('li', {}, x.path))) : '',
    ]
  }],
  missing: ['Not found', () => {
    const out = el('div', {}, el('p', {}, 'Loading…'))
    if (!data.notFound) return [el('p', {}, 'The 404 log is off. Set ultimateSeo.notFound.enabled to true to use it.')]
    ask(data.base.replace(/\/$/, '') + '/_seo/404', { headers: { authorization: 'Bearer ' + data.key } }).then(({ entries }) => out.replaceChildren(entries.length ? table(['Address', 'Times', 'Linked from'], entries.map(e => el('tr', {}, el('td', {}, e.path), el('td', {}, String(e.count)), el('td', {}, e.referrer || '')))) : el('p', {}, 'No missing pages since the server started.')), error => out.replaceChildren(el('p', { class: 'error' }, 'The log could not be read: ' + error.message + '.')))
    return [el('p', { class: 'soft' }, 'Addresses asked for on this development server that do not exist.'), out]
  }],
}

function report(info, moved) {
  const issues = info.findings
  const title = info.title.length
  const about = info.description.length
  return [
    moved ? el('p', { class: 'warn' }, 'This address redirects to ' + moved + '. That is the page shown here.') : '',
    el('p', { class: 'soft' }, 'As your browser got it from this development server, with your cookies.'),
    el('h2', {}, 'In search results'),
    el('div', { class: 'preview' }, el('span', { class: 'soft' }, info.site + info.path), el('b', {}, info.title || '(no title)'), el('span', {}, info.description || '(no description)')),
    el('p', { class: 'soft' }, 'An approximation. Title: ' + plural(title, 'character') + '. Description: ' + plural(about, 'character') + '. Search engines may show other text.'),
    el('h2', {}, issues.length ? plural(issues.length, 'finding') : 'No problems on this page'),
    issues.length ? el('ul', {}, issues.map(problem)) : '',
    el('h2', {}, 'Details'),
    el('dl', {},
      el('dt', {}, 'Canonical address'), el('dd', {}, info.canonicals.join(', ') || 'None'),
      el('dt', {}, 'Robots'), el('dd', {}, info.robots.join('; ') || 'Not set, so search engines may index it'),
      el('dt', {}, 'Structured data'), el('dd', {}, info.schema.join(', ') || 'None'),
      el('dt', {}, 'Sharing image'), el('dd', {}, info.image || 'None'),
      el('dt', {}, 'Links and images'), el('dd', {}, plural(info.links, 'internal link') + ', ' + plural(info.images, 'image'))),
    el('h2', {}, 'Headings'),
    info.headings.length ? el('ul', {}, info.headings.map(h => el('li', { style: 'padding-left:' + (h.level - 1) * 16 + 'px' }, el('span', { class: 'soft' }, 'H' + h.level + ' '), h.text))) : el('p', {}, 'None'),
    el('h2', {}, 'Writing' + (typeof info.advice.score === 'number' ? ': ' + info.advice.score + ' of 100' : '')),
    el('p', { class: 'soft' }, 'Editing advice, not a ranking signal.' + (typeof info.advice.score === 'number' ? '' : ' The page is too short to score.')),
    el('ul', {}, info.advice.checks.map(c => row(c.status, el('span', {}, c.message)))),
  ]
}

function open(name) {
  current = name
  for (const button of nav.children) {
    const on = button.dataset.name === name
    button.setAttribute('aria-selected', on)
    button.tabIndex = on ? 0 : -1
  }
  view.replaceChildren(...sections[name][1]().filter(Boolean))
}
async function load() {
  try {
    data = await ask(here + '/data')
    open(current)
  }
  catch (error) {
    view.replaceChildren(el('p', { class: 'error' }, 'The panel could not load: ' + error.message + '. Is the development server running?'))
  }
}
for (const [name, [label]] of Object.entries(sections))
  nav.append(el('button', { type: 'button', role: 'tab', 'data-name': name, 'aria-selected': 'false', 'aria-controls': 'view', on: { click: () => open(name) } }, label))
nav.addEventListener('keydown', (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
  if (!step) return
  const list = [...nav.children]
  const next = list[(list.indexOf(document.activeElement) + step + list.length) % list.length]
  next.focus()
  open(next.dataset.name)
})
document.getElementById('again').addEventListener('click', load)
try {
  // Inside Nuxt DevTools, start with the page that is open behind the panel.
  const outer = top.location.pathname
  if (top !== window && !outer.startsWith('/__')) path = outer
}
catch {}
load()
</script>
</body>
</html>
`
