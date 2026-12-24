/** Words, sentences and simple English word forms. */

/** Falls back to English when a page declares a language code that does not exist. */
function locale(lang: string): string {
  try {
    return Intl.getCanonicalLocales(lang || 'en')[0] ?? 'en'
  }
  catch {
    return 'en'
  }
}

const segmenters = new Map<string, Intl.Segmenter>()
function segmenter(lang: string, granularity: 'word' | 'sentence'): Intl.Segmenter {
  const key = `${lang}:${granularity}`
  let found = segmenters.get(key)
  if (!found) {
    found = new Intl.Segmenter(locale(lang), { granularity })
    segmenters.set(key, found)
  }
  return found
}

export const isEnglish = (lang: string) => !lang || /^en\b/i.test(lang)

export function words(text: string, lang = 'en'): string[] {
  const out: string[] = []
  const tag = locale(lang)
  for (const part of segmenter(lang, 'word').segment(text.normalize('NFC'))) {
    if (part.isWordLike)
      out.push(part.segment.toLocaleLowerCase(tag).replace(/[’']s?$/, ''))
  }
  return out
}

export function sentences(text: string, lang = 'en'): string[] {
  return [...segmenter(lang, 'sentence').segment(text)].map(s => s.segment.trim()).filter(s => /[\p{L}\p{N}]/u.test(s))
}

/** Joins common English forms (perfumes/perfume, layering/layer). Not a dictionary. */
export function stem(word: string): string {
  if (word.length < 4 || !/^[a-z]+$/.test(word))
    return word
  let base = word
  if (base.endsWith('ies') && base.length > 4)
    base = `${base.slice(0, -3)}y`
  else if (/(?:[sxz]|ch|sh)es$/.test(base))
    base = base.slice(0, -2)
  else if (base.endsWith('s') && !/(?:ss|us|is)$/.test(base))
    base = base.slice(0, -1)
  for (const ending of ['ing', 'ed']) {
    if (base.endsWith(ending) && base.length - ending.length >= 3 && /[aeiouy]/.test(base.slice(0, -ending.length))) {
      base = base.slice(0, -ending.length)
      if (/([^aeiouls])\1$/.test(base))
        base = base.slice(0, -1)
      break
    }
  }
  return base.length > 3 && base.endsWith('e') ? base.slice(0, -1) : base
}

export const stems = (text: string, lang = 'en') => {
  const list = words(text, lang)
  return isEnglish(lang) ? list.map(stem) : list
}

const STOP = new Set('a about after all also am an and any are as at be been before being but by can could did do does for from had has have he her here him his how i if in into is it its just me more most my no not of on one only or other our out over own she should so some such than that the their them then there these they this those to too up us very was we were what when where which while who why will with would you your'.split(' '))
export const isStop = (word: string) => STOP.has(word) || STOP.has(stem(word))

export function syllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '')
  if (clean.length <= 3)
    return 1
  const groups = clean.replace(/(?:[^laeiouy]es|[^aeiouytd]ed|[^laeiouy]e)$/, m => m[0]!).replace(/^y/, '').match(/[aeiouy]{1,2}/g)
  return groups?.length ?? 1
}
