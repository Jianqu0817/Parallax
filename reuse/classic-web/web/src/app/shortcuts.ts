import type {KeyboardEvent} from 'react'

type SubmitKey = Pick<KeyboardEvent, 'key' | 'keyCode' | 'ctrlKey' | 'metaKey' | 'shiftKey' |
  'altKey' | 'repeat' | 'defaultPrevented'> & {nativeEvent: {isComposing: boolean}}

export function isSubmitShortcut(event: SubmitKey, plainEnter = false) {
  return event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229
    && !event.shiftKey && !event.altKey && !event.defaultPrevented
    && (plainEnter || event.ctrlKey || event.metaKey)
}

export function submitTextarea(event: KeyboardEvent<HTMLTextAreaElement>, enabled: boolean, plainEnter = false) {
  if (!isSubmitShortcut(event, plainEnter)) return
  event.preventDefault()
  if (enabled && !event.repeat) event.currentTarget.form?.requestSubmit()
}
