import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { captureScroll, headingAtTop, restoreScroll } from '../src/utils/scrollAnchor'

let container: HTMLElement
let content: HTMLElement
let resize: () => void
const disconnect = vi.fn()

// jsdom has no layout, so each block gets a document offset by hand.
function place(el: HTMLElement, top: () => number) {
  el.getBoundingClientRect = () => ({ top: 100 + top() - container.scrollTop }) as DOMRect
}

let extra = 0

beforeEach(() => {
  extra = 0
  disconnect.mockClear()
  vi.useFakeTimers()
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback }
    observe() {}
    disconnect = disconnect
  })
  document.body.innerHTML = '<div id="c"><div id="d"><h2 id="one" data-line="1"></h2><p data-line="5"></p><h2 id="two" data-line="9"></h2></div></div>'
  container = document.getElementById('c')!
  content = document.getElementById('d')!
  container.getBoundingClientRect = () => ({ top: 100 }) as DOMRect
  const [one, p, two] = Array.from(content.children) as HTMLElement[]
  place(one, () => 0)
  place(p, () => 200 + extra)
  place(two, () => 600 + extra)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('scrollAnchor', () => {
  it('captures the block at the top of the view', () => {
    container.scrollTop = 250
    expect(captureScroll(container, content)).toEqual({ line: 5, offset: 50 })
  })

  it('captures the plain position at the very top or without line data', () => {
    expect(captureScroll(container, content)).toEqual({ line: null, offset: 0 })
    content.innerHTML = '<p></p>'
    container.scrollTop = 70
    expect(captureScroll(container, content)).toEqual({ line: null, offset: 70 })
  })

  it('restores by line and follows content that grows later', () => {
    const stop = restoreScroll(container, content, { line: 5, offset: 50 })
    expect(container.scrollTop).toBe(250)
    extra = 300
    resize()
    expect(container.scrollTop).toBe(550)
    stop()
  })

  it('keeps the place inside a block whose height changes', () => {
    const block = content.children[1] as HTMLElement
    let height = 200
    block.getBoundingClientRect = () => ({ top: 300 - container.scrollTop, height }) as DOMRect
    container.scrollTop = 300
    const anchor = captureScroll(container, content)
    height = 100
    restoreScroll(container, content, anchor)()
    expect(container.scrollTop).toBe(250)
  })

  it('restores a plain position when the line is unknown', () => {
    restoreScroll(container, content, { line: null, offset: 70 })()
    expect(container.scrollTop).toBe(70)
  })

  it.each(['wheel', 'pointerdown', 'touchstart', 'keydown'])('stops following after %s', (type) => {
    restoreScroll(container, content, { line: 5, offset: 0 })
    container.dispatchEvent(new Event(type, { bubbles: true }))
    expect(disconnect).toHaveBeenCalled()
  })

  it('stops following after a while', () => {
    restoreScroll(container, content, { line: 5, offset: 0 })
    vi.advanceTimersByTime(3000)
    expect(disconnect).toHaveBeenCalled()
  })

  it('finds the heading of the section at the top', () => {
    container.scrollTop = 250
    expect(headingAtTop(container, content)).toBe('one')
    container.scrollTop = 600
    expect(headingAtTop(container, content)).toBe('two')
  })
})
