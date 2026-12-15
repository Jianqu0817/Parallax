import { markdownTable } from '../components/dialogueBeats.ts';

const tables = new RegExp(markdownTable.source, 'g');

// Classic's stageSpeechText separates classroom prose from written material.
// Keep the whole answer in order instead of truncating it to one stage beat.
export function spokenProse(text: string) {
  return text
    .replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|\$\$[\s\S]*?(?:\$\$|$)|\\\[[\s\S]*?(?:\\\]|$)/g, '\n')
    .replace(tables, '')
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]*(?:\)|$)/g, '$1')
    .replace(/https?:\/\/[^\s，。！？]+/gi, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/[ \t]+/g, ' ').trim();
}

// Stable beats: reading the same answer later takes the same cache path.
export function speechParts(prose: string, final: boolean) {
  const result: string[] = [];
  let start = 0;
  for (let i = 0; i < prose.length; i++) {
    const size = i + 1 - start;
    const boundary = /[。！？!?；;\n]/.test(prose[i]) ||
      (prose[i] === '.' && /\s/.test(prose[i + 1] ?? ''));
    if ((boundary && size >= (start === 0 ? 28 : 100)) ||
        (size >= 180 && /[，,、\s]/.test(prose[i])) ||
        (size >= 360 && !/[\uD800-\uDBFF]/.test(prose[i]))) {
      const part = prose.slice(start, i + 1).trim();
      if (part) result.push(part);
      start = i + 1;
    }
  }
  if (final && prose.slice(start).trim()) result.push(prose.slice(start).trim());
  return result;
}
