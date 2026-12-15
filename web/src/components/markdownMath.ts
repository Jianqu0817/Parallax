type MathKind = 'inline' | 'display' | 'dollarInline' | 'dollarDisplay'
type MathSpan = {start: number; end: number; marker: string; kind: MathKind; complete: boolean}

const delimiters = {
  '\\(': {close: '\\)', kind: 'inline'},
  '\\[': {close: '\\]', kind: 'display'},
  '$': {close: '$', kind: 'dollarInline'},
  '$$': {close: '$$', kind: 'dollarDisplay'},
} as const
const syntax = /^ {0,3}(?:`{3,}[^`\n]*$|~{3,}[^\n]*)|`+|\\[^\n]|\$+/gm

function escaped(source: string, at: number) {
  let backslashes = 0
  while (source[at - 1 - backslashes] === '\\') backslashes++
  return backslashes % 2 !== 0
}

function* mathSpans(source: string): Generator<MathSpan> {
  const pattern = new RegExp(syntax)
  for (let match = pattern.exec(source); match; match = pattern.exec(source)) {
    const marker = match[0]
    const start = match.index
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(marker)
    if (fence && (marker[0] !== '`' || start === 0 || source[start - 1] === '\n')) {
      const close = new RegExp('^ {0,3}' + fence[1][0] + '{' + fence[1].length + ',}[ \\t\\r]*$', 'gm')
      close.lastIndex = pattern.lastIndex
      const end = close.exec(source)
      pattern.lastIndex = end ? close.lastIndex : source.length
      continue
    }
    if (marker.startsWith('`')) {
      const runs = /`+/g
      runs.lastIndex = pattern.lastIndex
      for (let run = runs.exec(source); run; run = runs.exec(source)) {
        if (run[0].length !== marker.length) continue
        pattern.lastIndex = runs.lastIndex
        break
      }
      continue
    }
    const delimiter = delimiters[marker as keyof typeof delimiters]
    if (!delimiter) continue
    const body = pattern.lastIndex
    const block = delimiter.kind === 'display' || delimiter.kind === 'dollarDisplay'
    let end = body
    while ((end = source.indexOf(delimiter.close, end)) >= 0) {
      const after = end + delimiter.close.length
      if (!block && source.slice(body, end).includes('\n')) break
      const dollar = marker.startsWith('$')
      if (end > body && !escaped(source, end)
        && (!dollar || (source[end - 1] !== '$' && source[after] !== '$'))) {
        pattern.lastIndex = after
        yield {start, end: after, marker, kind: delimiter.kind, complete: true}
        break
      }
      end = dollar ? end + 1 : after
    }
    if (pattern.lastIndex === body) {
      const newline = block ? -1 : source.indexOf('\n', body)
      yield {start, end: newline < 0 ? source.length : newline + 1, marker, kind: delimiter.kind, complete: false}
    }
  }
}

export function normalizeMathDelimiters(source: string) {
  let result = ''
  let cursor = 0
  for (const {start, end, marker, kind, complete} of mathSpans(source)) {
    if (!complete || kind === 'dollarInline') continue
    const body = source.slice(start + marker.length, end - marker.length)
    const lineStart = source.lastIndexOf('\n', start - 1) + 1
    const lineEnd = source.indexOf('\n', end)
    const before = source.slice(lineStart, start)
    const after = source.slice(end, lineEnd < 0 ? source.length : lineEnd)
    if (kind === 'dollarDisplay' && (before.trim() || after.trim() || body.includes('\n'))) continue
    result += source.slice(cursor, start)
    if (kind === 'inline') {
      result += '$' + body.trim() + '$'
    } else {
      if (before.trim()) result += '\n\n'
      result += '$$\n' + body.trim() + '\n$$'
      if (after.trim()) result += '\n\n'
    }
    cursor = end
  }
  return result + source.slice(cursor)
}

export function mathTypewriterUnits(source: string): string[] {
  const units: string[] = []
  let cursor = 0
  for (const {start, end, complete} of mathSpans(source)) {
    if (!complete) continue
    units.push(...Array.from(source.slice(cursor, start)), source.slice(start, end))
    cursor = end
  }
  units.push(...Array.from(source.slice(cursor)))
  return units
}

export function mathSafeSpeechCut(source: string, cut: number) {
  // A trailing backslash may be the first half of a delimiter split across SSE messages.
  if (cut === source.length && source.endsWith('\\')) return 0
  for (const {start, end, complete} of mathSpans(source)) {
    if (cut <= start) break
    if (cut < end || (!complete && cut === source.length)) return complete ? end : 0
  }
  return cut
}
