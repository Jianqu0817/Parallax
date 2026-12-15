// Adapted from Classic BeatPlayer: use a sentence ending first, then a clause or
// word boundary. Keep math and Markdown atoms intact; the full text stays in history.
export type DialogueBeat = {
  text: string;
  complete: boolean;
  detail?: '表格' | '代码' | '公式' | '原文';
};

const block = /```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|\$\$[\s\S]*?(?:\$\$|$)|\\\[[\s\S]*?(?:\\\]|$)/;
export const markdownTable = /(?<![^\n])[ \t]*\|[^\n]*\|[^\n]*\n[ \t]*\|[ \t]*:?-+[^\n]*(?:\n[ \t]*\|[^\n]*)*/;
const inline = /\\\([^\n]*?\\\)|\$[^$\n]+\$|`[^`\n]+`|!?\[[^\]\n]*\]\([^)\n]*\)|\*\*[^*\n]+\*\*|https?:\/\/[^\s，。！？]+/;
// A streamed link, emphasis or formula may contain punctuation. Until it closes,
// show its preview but don't paginate or send any of its contents to speech.
const unfinished = /((?:[\\*]|~{1,2}|\\\([^\n]*|\$[^$\n]*|`{1,2}[^`\n]*|!?\[[^\]\n]*(?:\](?:\([^)\n]*)?)?|\*\*[^*\n]*\*?|(?<![^\n])[ \t]*\|[^\n]*(?:\n[ \t]*\|?[ \t]*:?)?)$)/;
const prose = /[\u3400-\u9fff]+|(?<![^\n])#{1,6}[ \t]+|\w+(?:[.'-]\w+)*|[。！？!?；;]+[”’」』）]?|./;
const atoms = [block, markdownTable, inline];
const tokens = new RegExp([...atoms, prose].map(r => r.source).join('|'), 'gsu');
const streamTokens = new RegExp([...atoms, unfinished, prose].map(r => r.source).join('|'), 'gsu');

function width(str: string) {
  if (str.length === 1) return str.charCodeAt(0) < 128 ? 0.52 : 1;
  return str.length - (str.match(/[ -~]/g)?.length ?? 0) * 0.48;
}

export function dialogueBeats(source: string, final: boolean): DialogueBeat[] {
  const beats: DialogueBeat[] = [];
  let pending = '';
  let size = 0;
  let pause = 0;
  function flush(complete: boolean, position = pending.length) {
    const text = pending.slice(0, position).trim();
    if (text) beats.push({ text, complete });
    pending = pending.slice(position);
    size = width(pending);
    pause = 0;
  }

  for (const match of source.matchAll(final ? tokens : streamTokens)) {
    const token = match[0];
    const end = match.index + token.length;
    const atTail = !final && end === source.length;
    if (match[1]) {
      pending += token;
      break;
    }
    // Batch ordinary Chinese runs; only inspect the cut when a page fills up.
    if (/^[\u3400-\u9fff]/.test(token)) {
      let offset = 0;
      while (offset < token.length) {
        while (size > 63) flush(true, pause || pending.length);
        const take = Math.min(token.length - offset, Math.floor(64 - size));
        pending += token.slice(offset, offset + take);
        size += take;
        offset += take;
      }
      continue;
    }
    if (/^#+\s/.test(token)) flush(true);
    const count = width(token);
    const detail = /^```|^~~~/.test(token) ? '代码'
      : /^\s*\|[^\n]*\n/.test(token) ? '表格'
      : /^\$\$|^\\\[/.test(token) ? '公式'
      : count > 68 ? '原文' : undefined;
    if (detail) {
      flush(true);
      const growingTable = detail === '表格' && /^\n?[ \t]*$/.test(source.slice(end));
      beats.push({ text: token.trim(), complete: final || (!atTail && !growingTable), detail });
      continue;
    }
    if (token === '\r') continue;
    if (token === '\n') {
      if (pending.endsWith('\n')) continue;
      if (/^#+\s/.test(pending) && !pending.includes('\n')) pending += '\n';
      else if (size >= 24) flush(true);
      else if (size) pending += ' ';
      continue;
    }
    if (size + count > 64 && !/^[，。！？；：、,.?!;”’）]/.test(token)) {
      flush(true, pause || pending.length);
      if (size + count > 64) flush(true);
    }
    pending += token;
    size += count;
    if (!atTail && size >= 32 && (/^[。！？!?；;]/.test(token) ||
        (token === '.' && /\s/.test(source[match.index + 1] ?? '')))) {
      flush(true);
    } else if (size >= 32 && /^[，、：,: ]/.test(token)) {
      if (size >= 51 && token !== ' ') flush(true);
      else pause = pending.length;
    }
  }
  flush(final);
  return beats;
}
