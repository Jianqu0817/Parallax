import assert from 'node:assert/strict'
import {test} from 'node:test'
import {isSubmitShortcut, submitTextarea} from '../src/app/shortcuts.ts'
import {mathTypewriterUnits, normalizeMathDelimiters} from '../src/components/markdownMath.ts'
import {
  DIALOG_MIN_HEIGHT, DIALOG_SIZE_STORAGE_KEY, clampDialogRatio, dialogHeightForRatio, dialogRatioForHeight,
  dialogScalesForRatio, maxDialogHeight, parseDialogRatio, stepDialogRatio,
} from '../src/components/classroom/dialogResize.ts'

const raw = String.raw

test('normalizes LaTeX delimiters and standalone dollar blocks without changing fenced or inline code', () => {
  const code = [
    '```tex', raw`\[a\]`, '$$a$$', '```',
    '~~~md', raw`\(b\)`, '~~~',
    '保留 ``行内 ` ' + raw`\(c\)` + ' ``',
    raw`保留 \\(escaped\\)`,
  ].join('\n')
  const source = [raw`行内 \( x^2 \) 公式。`, raw`前\[ y = \sqrt{x} \]后`,
    '$$z^2$$', '$$', 'w=4', '$$', code, raw`末尾 \(v\)。`].join('\n')
  const expected = ['行内 $x^2$ 公式。', raw`前

$$
y = \sqrt{x}
$$

后`, '$$\nz^2\n$$', '$$', 'w=4', '$$', code, '末尾 $v$。'].join('\n')
  assert.equal(normalizeMathDelimiters(source), expected)
  assert.equal(normalizeMathDelimiters(expected), expected)
  assert.equal(normalizeMathDelimiters(raw`\[
    a+b
  \]`), '$$\na+b\n$$')
  const unclosedFence = ['````js', '```', raw`\[code\]`].join('\n')
  assert.equal(normalizeMathDelimiters(unclosedFence), unclosedFence)
})

test('reveals whole math formulas as typewriter units', () => {
  const formulas = [raw`$\frac{1}{2}$`, '$$\na + b\n$$', raw`\( x^2 \)`, raw`\[E=mc^2\]`]
  const text = '看' + formulas.join('，') + '🙂'
  assert.deepEqual(mathTypewriterUnits(text), ['看', formulas[0], '，', formulas[1], '，',
    formulas[2], '，', formulas[3], '🙂'])
  assert.deepEqual(mathTypewriterUnits('`$x$` 和 $x'), Array.from('`$x$` 和 $x'))
})

const enter = extra => ({
  key: 'Enter', keyCode: 13, ctrlKey: false, metaKey: false, shiftKey: false,
  altKey: false, repeat: false, defaultPrevented: false, nativeEvent: {isComposing: false}, ...extra,
})

test('only the classroom composer allows Enter without Ctrl or Cmd', () => {
  assert.equal(isSubmitShortcut(enter()), false)
  assert.equal(isSubmitShortcut(enter(), true), true)
  assert.equal(isSubmitShortcut(enter({ctrlKey: true})), true)
  assert.equal(isSubmitShortcut(enter({metaKey: true})), true)
  for (const modifier of ['shiftKey', 'altKey', 'defaultPrevented']) {
    assert.equal(isSubmitShortcut(enter({ctrlKey: true, [modifier]: true}), true), false)
  }
  assert.equal(isSubmitShortcut(enter({key: 'Space', ctrlKey: true}), true), false)
})

test('IME, disabled forms, and held keys never submit', () => {
  let submits = 0
  let prevented = 0
  function key(extra) {
    return enter({
      ctrlKey: true,
      preventDefault: () => prevented++,
      currentTarget: {form: {requestSubmit: () => submits++}},
      ...extra,
    })
  }
  submitTextarea(key({nativeEvent: {isComposing: true}}), true, true)
  submitTextarea(key({keyCode: 229}), true)
  assert.equal(prevented, 0)
  submitTextarea(key({repeat: true}), true)
  submitTextarea(key({}), false)
  assert.equal(submits, 0)
  assert.equal(prevented, 2)
  submitTextarea(key({}), true)
  assert.equal(submits, 1)
})

test('dialog height and font scales map linearly within the configured limits', () => {
  assert.equal(DIALOG_MIN_HEIGHT, 40)
  assert.equal(dialogHeightForRatio(0, 900), 40)
  assert.equal(maxDialogHeight(667), 200)
  assert.equal(maxDialogHeight(720), 216)
  assert.equal(maxDialogHeight(1080), 220)
  assert.equal(dialogHeightForRatio(1, 667), 200)
  assert.equal(dialogHeightForRatio(0.5, 1080), 130)
  assert.equal(dialogRatioForHeight(130, 1080), 0.5)
  assert.deepEqual(dialogScalesForRatio(0), {bodyScale: 1, metaScale: 1})
  assert.deepEqual(dialogScalesForRatio(0.5), {bodyScale: 1.375, metaScale: 1.15})
  assert.deepEqual(dialogScalesForRatio(1), {bodyScale: 1.75, metaScale: 1.3})
})

test('dialog drag values clamp at both limits and stay finite in very short windows', () => {
  assert.equal(clampDialogRatio(-2), 0)
  assert.equal(clampDialogRatio(2), 1)
  assert.equal(clampDialogRatio(NaN), 0)
  assert.equal(dialogRatioForHeight(20, 900), 0)
  assert.equal(dialogRatioForHeight(500, 900), 1)
  assert.equal(maxDialogHeight(100), 40)
  assert.equal(dialogHeightForRatio(1, 100), 40)
  assert.equal(dialogRatioForHeight(40, 100), 0)
})

test('dialog keyboard steps move by ten percentage points and stop at either end', () => {
  assert.equal(stepDialogRatio(0.2, 1), 0.3)
  assert.equal(stepDialogRatio(0.2, -1), 0.1)
  assert.equal(stepDialogRatio(0.05, -1), 0)
  assert.equal(stepDialogRatio(0.95, 1), 1)
})

test('dialog size restores a valid numeric ratio and rejects corrupt stored values', () => {
  assert.equal(DIALOG_SIZE_STORAGE_KEY, 'lh.stage.dialogSize')
  assert.equal(parseDialogRatio('0.65'), 0.65)
  assert.equal(parseDialogRatio('1'), 1)
  for (const value of [null, '', '   ', 'oops', 'NaN', 'null', '[]', '"0.8"', '1.01', '-0.01', '1e1000']) {
    assert.equal(parseDialogRatio(value), 0)
  }
})
