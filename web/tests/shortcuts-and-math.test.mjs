import test from 'node:test';
import assert from 'node:assert/strict';
import { isSubmitShortcut } from '../src/components/shortcuts.ts';
import { normalizeMathDelimiters } from '../src/components/markdownMath.ts';

test('IME composition and Shift+Enter never trigger submission', () => {
  const base = {
    key: 'Enter',
    keyCode: 13,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    repeat: false,
    defaultPrevented: false,
    nativeEvent: { isComposing: false },
  };

  assert.equal(isSubmitShortcut(base, true), true);
  assert.equal(isSubmitShortcut({ ...base, nativeEvent: { isComposing: true } }, true), false);
  assert.equal(isSubmitShortcut({ ...base, keyCode: 229 }, true), false);
  assert.equal(isSubmitShortcut({ ...base, shiftKey: true }, true), false);
  assert.equal(isSubmitShortcut({ ...base, ctrlKey: true }, false), true);
  assert.equal(isSubmitShortcut(base, false), false);
});

test('normalizeMathDelimiters converts LaTeX brackets while preserving code fences', () => {
  const src = String.raw`Inline \(a + b\) and block \[T_{e2e} = W_q + S\] and ` + '`\\(not_math\\)`';
  const out = normalizeMathDelimiters(src);
  assert.ok(out.includes('$a + b$'));
  assert.ok(out.includes('$$\nT_{e2e} = W_q + S\n$$'));
  assert.ok(out.includes('`\\(not_math\\)`'));
});
