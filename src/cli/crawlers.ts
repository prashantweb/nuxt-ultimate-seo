import type { Finding, PageRecord } from '../runtime/core'
import { isShown, readPage } from '../runtime/core'

const PERSON = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
/** The names crawlers give themselves. Losing `search` ones costs traffic; the rest is a choice. */
export const AGENTS: { name: string, search: boolean, agent: string }[] = [
  { name: 'Googlebot', search: true, agent: 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' },
  { name: 'Bingbot', search: true, agent: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/143.0.0.0 Safari/537.36' },
  { name: 'Pinterestbot', search: true, agent: 'Mozilla/5.0 (compatible; Pinterestbot/1.0; +https://www.pinterest.com/bot.html)' },
  { name: 'OAI-SearchBot', search: false, agent: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot' },
  { name: 'PerplexityBot', search: false, agent: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)' },
  { name: 'Claude-SearchBot', search: false, agent: 'Mozilla/5.0 (compatible; Claude-SearchBot/1.0; +https://www.anthropic.com)' },
]

/**
 * Asks for a few pages under the names of crawlers. The requests come from this
 * computer, so a firewall that verifies crawlers may refuse them and still let
 * the real ones in.
 */
export async function checkCrawlers(origin: string, pages: PageRecord[], request: typeof fetch = fetch): Promise<{ findings: Finding[], asked: number }> {
  const findings: Finding[] = []
  const shown = pages.filter(isShown)
  const deepest = [...shown].sort((a, b) => b.text.length - a.text.length)[0]
  const paths = [...new Set([shown[0]?.path, deepest?.path].filter(p => p !== undefined))]
  const get = async (path: string, agent: string) => {
    try {
      const response = await request(origin + path, { redirect: 'manual', headers: { 'user-agent': agent, 'accept': 'text/html' }, signal: AbortSignal.timeout(20_000) })
      return { status: response.status, challenged: !!response.headers.get('cf-mitigated'), page: readPage(await response.text(), { url: origin + path }) }
    }
    catch {
      return { status: 0, challenged: false, page: undefined }
    }
  }
  let asked = 0
  for (const path of paths) {
    const normal = await get(path, PERSON)
    if (normal.status !== 200)
      continue
    for (const { name, search, agent } of AGENTS) {
      asked++
      const reply = await get(path, agent)
      if (reply.status !== 200 || reply.challenged) {
        if (!findings.some(f => f.message.includes(name)))
          findings.push({ severity: search ? 'warn' : 'info', code: 'crawler-refused', evidence: 'technical', target: path, message: `${path} opens for people, but a request that calls itself ${name} gets ${reply.status ? `status ${reply.status}` : 'no answer'}.`, fix: search ? `Look for ${name} in your firewall's log. It may refuse only imitations like this one.` : 'Fine if you block it on purpose.' })
        continue
      }
      // Showing crawlers something else than people is cloaking.
      const [people, bot] = [normal.page!.text.length, reply.page!.text.length]
      if (search && (reply.page!.title !== normal.page!.title || (people > 500 && Math.abs(people - bot) / Math.max(people, bot) > 0.5)))
        findings.push({ severity: 'warn', code: 'crawler-other-content', evidence: 'google-documented', target: path, message: `${path} shows ${name} something else than people: "${reply.page!.title}" and ${bot} letters of text, instead of "${normal.page!.title}" and ${people}.`, fix: 'Send everyone the same page. Google treats the opposite as cloaking.' })
    }
  }
  return { findings, asked }
}
