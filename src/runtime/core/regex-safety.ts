/** Longest path a regular-expression rule is tried against. */
export const MAX_REGEX_PATH = 512
const MAX_SOURCE = 200
const MAX_COST = 1_000_000

/**
 * Upper-bounds how many ways an anchored pattern can be tried against a path of
 * MAX_REGEX_PATH characters, and rejects patterns that could backtrack badly.
 * Deliberately conservative: a safe pattern may be refused, a slow one is not let in.
 */
export function checkRegex(source: string): { ok: true } | { ok: false, reason: string } {
  if (source.length > MAX_SOURCE)
    return { ok: false, reason: `longer than ${MAX_SOURCE} characters` }
  if (/[^\u0020-\u007E]/.test(source))
    return { ok: false, reason: 'contains non-ASCII characters; write them percent-encoded, as they appear in the URL' }
  try {
    new RegExp(source)
  }
  catch (error) {
    return { ok: false, reason: (error as Error).message }
  }

  let i = 0
  let failure = ''
  const fail = (reason: string) => {
    failure ||= reason
    return Infinity
  }

  function alternatives(): number {
    let total = 0
    let cost = 1
    while (i < source.length && source[i] !== ')') {
      if (source[i] === '|') {
        i++
        total += cost
        cost = 1
        continue
      }
      cost *= quantified(atom())
    }
    return total + cost
  }

  function atom(): number {
    const char = source[i++]
    if (char === '\\') {
      const next = source[i++]!
      if (/[1-9k]/.test(next))
        return fail('uses a backreference')
      return 1
    }
    if (char === '[') {
      if (source[i] === '^')
        i++
      if (source[i] === ']')
        i++
      while (i < source.length && source[i] !== ']')
        i += source[i] === '\\' ? 2 : 1
      i++
      return 1
    }
    if (char === '(') {
      if (source[i] === '?') {
        if (source[i + 1] === ':')
          i += 2
        else if (source[i + 1] === '<' && !/[=!]/.test(source[i + 2]!))
          i = source.indexOf('>', i) + 1
        else
          return fail('uses a lookahead or lookbehind')
      }
      const cost = alternatives()
      i++
      return cost
    }
    return 1
  }

  function quantified(cost: number): number {
    let min: number
    let max: number
    const char = source[i]
    const braces = /^\{(\d+)(?:(,)(\d*))?\}/.exec(source.slice(i))
    if (char === '*' || char === '+') {
      min = char === '*' ? 0 : 1
      max = Infinity
      i++
    }
    else if (char === '?') {
      min = 0
      max = 1
      i++
    }
    else if (braces) {
      min = Number(braces[1])
      max = braces[2] ? (braces[3] ? Number(braces[3]) : Infinity) : min
      i += braces[0].length
    }
    else {
      return cost
    }
    if (source[i] === '?')
      i++
    if (cost > 1 && max > 1) {
      if (max === Infinity)
        return fail('repeats a group that can itself match in several ways')
      return cost ** max * (max - min + 1)
    }
    const choices = max === Infinity ? MAX_REGEX_PATH : max - min + 1
    return cost * choices
  }

  const cost = alternatives()
  if (failure)
    return { ok: false, reason: failure }
  if (!(cost <= MAX_COST))
    return { ok: false, reason: 'has too many repeats that can overlap' }
  return { ok: true }
}
