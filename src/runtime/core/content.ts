import type { PageHints } from './links'
import type { Finding, PageRecord } from './types'
import { isEnglish, isStop, sentences, stems, syllables, words } from './language'
import { stripSlash } from './url'

export type CheckStatus = 'good' | 'improve' | 'poor'
export interface ContentCheck {
  id: string
  group: 'keyphrase' | 'readability' | 'structure' | 'evidence'
  status: CheckStatus
  message: string
}
export interface ContentReport {
  path: string
  /** 0 to 100. An editing aid, not a ranking score. Missing when the page is too short to judge. */
  score?: number
  words: number
  checks: ContentCheck[]
}

export const MAX_KEYPHRASES = 5
/** Below this, most checks have nothing to measure and a score would mislead. */
export const MIN_WORDS = 100
const POINTS: Record<CheckStatus, number> = { good: 1, improve: 0.5, poor: 0 }
const BE = new Set(['am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'gets', 'got'])
const IRREGULAR = new Set('born bought brought built caught chosen cut done drawn driven eaten fallen felt found forgotten given gone grown held hidden hit kept known laid led left lost made meant met paid put read said seen sent set shown sold spent taken taught thought thrown told torn understood won worn written'.split(' '))
const NOT_PARTICIPLE = new Set('indeed need speed red bed feed seed hundred sacred naked wicked tired excited interested'.split(' '))
const LINKERS = /\b(?:also|although|as a result|because|before|besides|but|consequently|finally|first|for example|for instance|however|in addition|in contrast|in other words|instead|meanwhile|moreover|next|on the other hand|otherwise|second|similarly|since|so|still|such as|then|therefore|though|thus|unless|until|whereas|while|yet)\b/i
const TERMS: [RegExp, string][] = [
  [/\bblacklist(?:s|ed|ing)?\b/i, 'blocklist'],
  [/\bwhitelist(?:s|ed|ing)?\b/i, 'allowlist'],
  [/\bmankind\b/i, 'humanity or people'],
  [/\bmanpower\b/i, 'staff or workforce'],
  [/\bcrazy\b/i, 'surprising or intense'],
  [/\bfiremen\b/i, 'firefighters'],
  [/\bthe disabled\b/i, 'disabled people'],
]

function countPhrase(phrase: string, tokens: string[], lang: string): number {
  const target = stems(phrase, lang)
  if (!target.length)
    return 0
  let count = 0
  for (let i = 0; i <= tokens.length - target.length; i++) {
    if (target.every((word, j) => tokens[i + j] === word)) {
      count++
      i += target.length - 1
    }
  }
  return count
}

/** All meaningful words of a phrase appear, in any order. */
function mentions(phrase: string, text: string, lang: string): boolean {
  const have = new Set(stems(text, lang))
  const need = stems(phrase, lang).filter(w => !isStop(w))
  return need.length > 0 && need.every(w => have.has(w))
}

export function scoreContent(page: PageRecord, keyphrases: string[] = []): ContentReport {
  const { lang, blocks } = page
  const english = isEnglish(lang)
  const checks: ContentCheck[] = []
  const add = (group: ContentCheck['group'], id: string, status: CheckStatus, message: string) => checks.push({ group, id, status, message })

  const prose = blocks.filter(b => !/^(?:h[1-6]|pre|th)$/.test(b.tag))
  const headings = blocks.filter(b => /^h[2-6]$/.test(b.tag))
  const text = prose.map(b => b.text).join('\n')
  const all = words(text, lang)
  const total = all.length
  const lines = prose.flatMap(b => sentences(b.text, lang))
  const tokens = stems(text, lang)
  const share = (n: number) => Math.round(n / Math.max(1, lines.length) * 100)

  // --- Keyphrases: is the topic clear? Repeating it more never earns points. ---
  const used = keyphrases.map(k => k.trim()).filter(Boolean).slice(0, MAX_KEYPHRASES)
  used.forEach((phrase, index) => {
    const label = `"${phrase}"`
    const count = countPhrase(phrase, tokens, lang)
    const size = Math.max(1, stems(phrase, lang).length)
    const density = count * size / Math.max(1, total) * 100
    if (index === 0) {
      add('keyphrase', 'phrase-title', mentions(phrase, page.title, lang) ? 'good' : 'poor', mentions(phrase, page.title, lang) ? `${label} is in the title.` : `Put ${label} in the title.`)
      const opening = prose.slice(0, 2).map(b => b.text).join(' ')
      add('keyphrase', 'phrase-opening', mentions(phrase, opening, lang) ? 'good' : 'improve', mentions(phrase, opening, lang) ? `${label} is in the opening.` : `Mention ${label} in the first two paragraphs.`)
      add('keyphrase', 'phrase-description', mentions(phrase, page.description, lang) ? 'good' : 'improve', mentions(phrase, page.description, lang) ? `${label} is in the description.` : `Mention ${label} in the description.`)
    }
    if (count >= 4 && density > 3)
      add('keyphrase', `phrase-stuffing-${index}`, 'poor', `${label} appears ${count} times (${density.toFixed(1)}% of the words). It may read as stuffing.`)
    else
      add('keyphrase', `phrase-present-${index}`, count || mentions(phrase, text, lang) ? 'good' : 'poor', count || mentions(phrase, text, lang) ? `${label} is covered.` : `${label} is not covered in the text.`)
  })
  if (keyphrases.length > MAX_KEYPHRASES)
    add('keyphrase', 'phrase-limit', 'improve', `${keyphrases.length} keyphrases are set; only the first ${MAX_KEYPHRASES} are checked.`)

  // --- Readability ---
  if (lines.length >= 5) {
    const long = lines.filter(l => words(l, lang).length > 25).length
    add('readability', 'sentence-length', share(long) <= 25 ? 'good' : share(long) <= 35 ? 'improve' : 'poor', `${share(long)}% of sentences are longer than 25 words.`)
    if (english) {
      const count = all.reduce((sum, w) => sum + syllables(w), 0)
      const ease = Math.round(206.835 - 1.015 * total / lines.length - 84.6 * count / Math.max(1, total))
      add('readability', 'reading-ease', ease >= 60 ? 'good' : ease >= 45 ? 'improve' : 'poor', `Flesch reading ease is ${Math.max(0, Math.min(100, ease))} (60 or more is plain English).`)
      const passive = lines.filter((line) => {
        const w = words(line)
        return w.some((x, i) => BE.has(x) && w.slice(i + 1, i + 3).some(y => IRREGULAR.has(y) || (y.length > 4 && y.endsWith('ed') && !NOT_PARTICIPLE.has(y))))
      }).length
      add('readability', 'passive-voice', share(passive) <= 15 ? 'good' : share(passive) <= 25 ? 'improve' : 'poor', `About ${share(passive)}% of sentences look passive.`)
      const linked = lines.filter(l => LINKERS.test(l)).length
      add('readability', 'linking-words', share(linked) >= 8 ? 'good' : 'improve', `${share(linked)}% of sentences use a linking word such as "because" or "however".`)
    }
  }
  const wall = prose.filter(b => b.tag === 'p' && words(b.text, lang).length > 150).length
  add('readability', 'paragraph-length', wall ? 'improve' : 'good', wall ? `${wall} paragraph(s) are longer than 150 words.` : 'Paragraphs are a readable length.')
  if (english) {
    const found = TERMS.filter(([pattern]) => pattern.test(text))
    if (found.length)
      add('readability', 'inclusive-language', 'improve', `Consider other words: ${found.map(([pattern, better]) => `"${pattern.exec(text)![0]}" (${better})`).join(', ')}.`)
  }

  // --- Structure ---
  const gaps: number[] = []
  let since = 0
  for (const block of blocks) {
    if (/^h[2-6]$/.test(block.tag)) {
      gaps.push(since)
      since = 0
    }
    else if (block.tag !== 'h1') {
      since += words(block.text, lang).length
    }
  }
  gaps.push(since)
  const widest = Math.max(...gaps)
  if (total > 300)
    add('structure', 'subheadings', widest <= 300 ? 'good' : widest <= 450 ? 'improve' : 'poor', `The longest stretch without a subheading is ${widest} words.`)
  const levels = blocks.filter(b => /^h[1-6]$/.test(b.tag)).map(b => Number(b.tag[1]))
  const jump = levels.findIndex((level, i) => i > 0 && level > levels[i - 1]! + 1)
  if (levels.length > 1)
    add('structure', 'heading-order', jump > 0 ? 'improve' : 'good', jump > 0 ? `Headings jump from H${levels[jump - 1]} to H${levels[jump]}, before "${blocks.filter(b => /^h[1-6]$/.test(b.tag))[jump]!.text.slice(0, 60)}".` : 'Headings are in order.')
  const questions = headings.filter(h => /[?？]$/.test(h.text) || (english && /^(?:how (?:to|do|does|can|should|much|many|long|often)\b|what (?:is|are|does)\b|(?:can|do|does|is|are|should) \w+ )/i.test(h.text)))
  if (questions.length) {
    const slow = questions.filter((question) => {
      const at = blocks.indexOf(question)
      const answer = blocks[at + 1]
      const count = answer && !/^h[1-6]$/.test(answer.tag) ? words(answer.text, lang).length : 0
      // A list or table straight after the question is a direct answer too.
      return !(answer && /^(?:li|td|dd)$/.test(answer.tag)) && (count < 8 || count > 80)
    })
    add('structure', 'answer-first', slow.length === 0 ? 'good' : slow.length < questions.length ? 'improve' : 'poor', slow.length ? `${slow.length} of ${questions.length} question headings are not followed by a short direct answer, for example "${slow[0]!.text.slice(0, 80)}".` : 'Question headings are followed by a direct answer.')
  }
  const noAlt = page.images.filter(i => i.alt === undefined).length
  if (page.images.length)
    add('structure', 'image-alt', noAlt ? 'poor' : 'good', noAlt ? `${noAlt} image(s) have no alt attribute.` : 'Every image has an alt attribute.')

  // --- Evidence: signs a reader can check the claims ---
  if (total > 300) {
    const figures = lines.filter(l => /\d/.test(l)).length
    add('evidence', 'figures', figures >= 2 ? 'good' : 'improve', figures >= 2 ? `${figures} sentences give a figure or date.` : 'Few sentences give a figure or date.')
    // Tools, policies and home pages do not need a publication date.
    const article = page.jsonLd.some(b => b.types.some(t => /(?:Article|BlogPosting)$/.test(t)))
    const dates = page.jsonLd.some(b => /"datePublished"/.test(JSON.stringify(b.data ?? '')))
    if (article)
      add('evidence', 'date', dates ? 'good' : 'improve', dates ? 'A publication date is marked up.' : 'No publication date is marked up.')
  }

  const score = total >= MIN_WORDS ? Math.round(checks.reduce((sum, c) => sum + POINTS[c.status], 0) / checks.length * 100) : undefined
  return { path: page.path, ...(score === undefined ? {} : { score }), words: total, checks }
}

/** Pages that aim at the same search and may compete with each other. */
export function findCannibalization(pages: PageRecord[], hints: PageHints[] = []): Finding[] {
  const findings: Finding[] = []
  const live = pages.filter(p => p.status === 200 && !p.redirectedTo)
  const langs = new Map(live.map(p => [stripSlash(p.path), p.lang]))
  const targets = new Map<string, { phrase: string, paths: string[] }>()
  for (const hint of hints) {
    const path = stripSlash(hint.path)
    const phrase = hint.keyphrases?.[0]
    if (!phrase || !langs.has(path))
      continue
    const lang = langs.get(path)!
    const key = `${lang}:${stems(phrase, lang).filter(w => !isStop(w)).sort().join(' ')}`
    const entry = targets.get(key) ?? { phrase, paths: [] }
    entry.paths.push(path)
    targets.set(key, entry)
  }
  const reported = new Set<string>()
  for (const { phrase, paths } of targets.values()) {
    if (paths.length > 1) {
      paths.forEach(a => paths.forEach(b => reported.add(`${a}|${b}`)))
      findings.push({ code: 'content-same-keyphrase', severity: 'warn', evidence: 'heuristic', target: paths[0], message: `${paths.length} pages share the main keyphrase "${phrase}": ${paths.join(', ')}.`, fix: 'Give each page its own topic, or merge them and redirect.' })
    }
  }
  const titles = live.map(p => ({ path: stripSlash(p.path), lang: p.lang, set: new Set(stems(p.title.split(/\s[|–—]\s/)[0]!, p.lang).filter(w => !isStop(w))) })).filter(t => t.set.size >= 3)
  titles.forEach((a, i) => titles.slice(i + 1).forEach((b) => {
    if (a.lang !== b.lang || reported.has(`${a.path}|${b.path}`))
      return
    const shared = [...a.set].filter(w => b.set.has(w)).length
    const score = shared / (a.set.size + b.set.size - shared)
    if (score >= 0.75 && score < 1)
      findings.push({ code: 'content-similar-titles', severity: 'info', evidence: 'heuristic', target: a.path, message: `${a.path} and ${b.path} have very similar titles.` })
  }))
  return findings
}
