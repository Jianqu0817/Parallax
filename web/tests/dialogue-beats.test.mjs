import test from 'node:test';
import assert from 'node:assert/strict';
import { dialogueBeats } from '../src/components/dialogueBeats.ts';
import { speechParts, spokenProse } from '../src/voice/speech.ts';

test('课堂只显示当前语意段，续写不改已完成的句子', () => {
  const first = '假设你正在读一部长篇小说，想理解眼前这句话，真的需要把之前的每一页都重新读一遍吗？';
  const second = '这里需要比较的不是方法名字，而是它们在相同显存预算下到底能保留多少有用的信息。';
  const partial = dialogueBeats(first + second.slice(0, 8), false);
  assert.deepEqual(partial.map(x => x.complete), [true, false]);
  const full = dialogueBeats(first + second, true);
  assert.deepEqual(full[0], partial[0]);
  assert.equal(full[1].text, second);
  const unbroken = '甲乙丙丁'.repeat(70);
  const pages = dialogueBeats(unbroken, true);
  assert.ok(pages.every(b => b.text.length <= 64));
  assert.equal(pages.map(b => b.text).join(''), unbroken);
});

test('技术材料完整保留，英文单词和行内算式不从中间断开', () => {
  const code = '```js\nconst num = 1;\nconsole.log(num);\n```';
  const table = '| A | B |\n|---|---|\n| 1 | 2 |';
  const formula = '$$x = \\sqrt{1+y}$$';
  const math = '$a + b = 20$';
  const beats = dialogueBeats([code, table, formula, '一'.repeat(59) + math, '二'.repeat(59) + 'Parallelism'].join('\n'), true);
  assert.deepEqual(beats.filter(x => x.detail).map(x => x.text), [code, table, formula]);
  for (const s of [math, 'Parallelism']) assert.ok(beats.some(b => b.text.includes(s)));
  assert.equal(spokenProse([table, code, formula, '看[正文](https://example.org)。'].join('\n')), '看正文。');
  assert.deepEqual(speechParts('不完整', false), []);
  assert.deepEqual(speechParts('完整。', true), ['完整。']);
});


test('流式补全标记、引号和表格时，已可朗读的段落保持不变', () => {
  const first = '前文'.repeat(20) + '？”';
  const table = '| 样本 | 时间 |\n| --- | --- |\n| A | 7 ms |';
  for (const atom of ['**重点。' + '条件'.repeat(18) + '**', '$x; y = z$', '`a; b`',
    '[参见。原文](https://example.org)', table, '$$x + y = z$$', '```js\nx = 1;\n```']) {
    const source = first + '解释'.repeat(16) + (atom === table ? '\n' : '') + atom + '\n继续。';
    const full = dialogueBeats(source, true);
    assert.ok(full.some(page => page.text.includes(atom)));
    for (let i = 1; i < source.length; i++) {
      const ready = dialogueBeats(source.slice(0, i), false).filter(page => page.complete);
      assert.deepEqual(ready, full.slice(0, ready.length));
    }
  }
});

test('短标题跟随正文，单独的竖线和绝对值不是表格', () => {
  const pages = dialogueBeats('前一段。\n\n## 绝对值\n\n|x| 和 |y| 如何比较？', true);
  assert.deepEqual(pages.map(page => page.text), ['前一段。', '## 绝对值\n|x| 和 |y| 如何比较？']);
  assert.equal(pages[1].detail, undefined);
  assert.equal(spokenProse(pages[1].text), '绝对值\n|x| 和 |y| 如何比较？');
  assert.deepEqual(dialogueBeats('|', true), [{ text: '|', complete: true }]);
});
