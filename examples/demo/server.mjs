// A tiny made-up coffee blog with a few planted SEO problems. No packages needed.
//   node examples/demo/server.mjs
//   http://localhost:4801  the "live" site
//   http://localhost:4802  the "next" version, which would hurt it
import { createServer } from 'node:http'

const text = {
  'aeropress-basics': ['AeroPress basics: a first cup in two minutes', 'Grind 15 g of coffee, pour 200 g of water and press slowly. A short guide for the first week.', 'Start with water just off the boil. Stir three times, wait a minute, then press for about thirty seconds. If the cup tastes thin, grind finer before you change anything else. If it bites, use cooler water. Write down one change at a time, or you will not know which one helped.'],
  'grind-size-guide': ['Coffee grind sizes explained with kitchen words', 'Sea salt, sand or flour? Match the grind to your brewer without buying a new grinder.', 'Coarse coffee looks like sea salt and suits a French press. Medium looks like sand and suits a filter. Fine feels like flour with a little grit and suits espresso. When a brew runs too fast, go one step finer. When it stalls and tastes harsh, go one step coarser.'],
  'store-coffee-beans': ['How to store coffee beans so they stay fresh', 'A closed bag in a dark cupboard beats the fridge. What to do with a bag you will not finish.', 'Keep beans in the bag they came in, squeeze the air out and close it well. Light, heat and damp do the harm, so the shelf above the cooker is the wrong place. Freeze half of a large bag in small portions and open each portion once.'],
  'french-press-cleaning': ['French press cleaning in three small steps', 'Oily grounds make the next cup taste old. Take the filter apart once a week.', 'Tip the grounds into the bin and never the sink. Unscrew the filter, wash the mesh on both sides and dry the parts before you put them back. A press that smells of yesterday will make tomorrow taste of it as well.'],
}

function site(next) {
  const port = next ? 4802 : 4801
  const base = `http://localhost:${port}`
  const pages = Object.keys(text).filter(s => !(next && s === 'grind-size-guide'))
  const wrap = ({ path, title, description, head = '', body }) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${title}</title>${description ? `<meta name="description" content="${description}">` : ''}<link rel="canonical" href="${base}${path}">${head}</head>
<body><header><a href="/">Slow Kettle</a></header><main>${body}</main><footer><a href="/about">About Slow Kettle</a></footer></body></html>`
  const routes = {
    '/': wrap({ path: '/', title: 'Slow Kettle: notes on coffee at home', description: 'Short, tested notes for people who make coffee at home.', body: `<h1>Slow Kettle</h1><p>Short notes for people who make coffee at home.</p><ul>${pages.map(s => `<li><a href="/${s}">${text[s][0]}</a></li>`).join('')}</ul>` }),
    '/about': wrap({ path: '/about', title: 'About Slow Kettle', description: 'Who writes these notes, and how they are tested.', body: '<h1>About Slow Kettle</h1><p>Mina Okafor writes these notes at a small kitchen table and tests each one for a week.</p>' }),
    '/robots.txt': `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`,
    '/sitemap.xml': `<urlset>${['/', '/about', ...pages.map(s => `/${s}`)].map(p => `<url><loc>${base}${p}</loc></url>`).join('')}</urlset>`,
  }
  for (const s of pages) {
    const [title, description, body] = text[s]
    let head = `<meta property="og:type" content="article"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Article', 'headline': title, 'datePublished': '2026-11-02', 'author': { '@type': 'Person', 'name': 'Mina Okafor', 'url': `${base}/about` } })}</script>`
    let more = '<p>By <a href="/about">Mina Okafor</a>, 2 November 2026</p>'
    // Planted problems
    if (s === 'store-coffee-beans')
      more += '<p>The jar I use is <a href="https://amzn.to/example">this one</a>. More about grinding: <a href="/grind-sizes">click here</a>.</p>'
    if (s === 'french-press-cleaning')
      head += '<meta name="robots" content="max-snippet:0">'
    if (next && s === 'aeropress-basics')
      head += '<meta name="robots" content="noindex">'
    routes[`/${s}`] = wrap({ path: `/${s}`, title, description: s === 'french-press-cleaning' ? '' : description, head, body: `<h1>${title}</h1>${more}<p>${body}</p>` })
  }
  createServer((request, response) => {
    const path = new URL(request.url, base).pathname
    const page = routes[path]
    const type = path.endsWith('.xml') ? 'application/xml' : path.endsWith('.txt') ? 'text/plain' : 'text/html'
    response.writeHead(page ? 200 : 404, { 'content-type': `${type}; charset=utf-8` })
    response.end(page ?? '<!DOCTYPE html><title>Not found</title><h1>Not found</h1>')
  }).listen(port, () => console.log(`${next ? 'Next version' : 'Live site   '} ${base}`))
}

site(false)
site(true)
