import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePanes } from '../src/composables/usePanes'
import { useViewerSettings } from '../src/composables/useViewerSettings'
import { isZenShortcut, useZenMode } from '../src/composables/useZenMode'

vi.hoisted(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
})

function press(init: KeyboardEventInit, target: HTMLElement = document.body) {
  const e = new KeyboardEvent('keydown', { bubbles: true, ...init })
  target.dispatchEvent(e)
  return e
}

describe('isZenShortcut', () => {
  const keys = { code: 'KeyZ', ctrlKey: true, shiftKey: true }

  it('matches Ctrl+Shift+Z on English and Korean input sources', () => {
    expect(isZenShortcut(press({ ...keys, key: 'Z' }))).toBe(true)
    expect(isZenShortcut(press({ ...keys, key: 'ㅋ' }))).toBe(true)
  })

  it('ignores undo, redo and a key that is held down', () => {
    expect(isZenShortcut(press({ ...keys, shiftKey: false }))).toBe(false)
    expect(isZenShortcut(press({ ...keys, ctrlKey: false, metaKey: true }))).toBe(false)
    expect(isZenShortcut(press({ ...keys, repeat: true }))).toBe(false)
  })

  it('leaves the keys to text fields', () => {
    const input = document.body.appendChild(document.createElement('input'))
    expect(isZenShortcut(press(keys, input))).toBe(false)
    input.remove()
  })
})

describe('useZenMode', () => {
  const { zen, toggleZen, exitZen, isZenPane } = useZenMode()
  const { setPaneDocument } = usePanes()

  beforeEach(() => setPaneDocument(1, 's1', 'a.md'))
  afterEach(exitZen)

  it('shows only the active pane', () => {
    toggleZen()
    expect(isZenPane(1)).toBe(true)
    expect(isZenPane(2)).toBe(false)
    toggleZen()
    expect(isZenPane(1)).toBe(false)
  })

  it('does not start without a document', () => {
    setPaneDocument(1, null, null)
    toggleZen()
    expect(zen.value).toBe(false)
  })

  it('starts with the contents list open and keeps the saved choice', () => {
    const { isTocCollapsed, toggleToc } = useViewerSettings()
    toggleToc(1)
    expect(isTocCollapsed(1)).toBe(true)
    toggleZen()
    expect(isTocCollapsed(1)).toBe(false)
    toggleToc(1)
    expect(isTocCollapsed(1)).toBe(true)
    toggleToc(1)
    exitZen()
    expect(isTocCollapsed(1)).toBe(true)
  })
})
