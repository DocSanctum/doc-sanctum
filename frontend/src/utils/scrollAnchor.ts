export interface ScrollAnchor {
  // Source line of the block at the top of the view, or null to use offset as scrollTop.
  line: number | null
  offset: number
  // Share of the block above the view. It still fits after the text wraps differently.
  ratio?: number
}

const FOLLOW_MS = 3000
const USER_INPUT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown']

function lastAtTop(container: HTMLElement, elements: Iterable<HTMLElement>): HTMLElement | null {
  // One pixel of tolerance absorbs fractional layout positions.
  const limit = container.getBoundingClientRect().top + 1
  let found: HTMLElement | null = null
  for (const el of elements) {
    if (el.getBoundingClientRect().top > limit) break
    found = el
  }
  return found
}

// Nested blocks can share a source line, so the first one always represents it.
function blockAtLine(content: HTMLElement, line: string): HTMLElement | null {
  return content.querySelector<HTMLElement>(`[data-line="${line}"]`)
}

export function captureScroll(container: HTMLElement, content: HTMLElement): ScrollAnchor {
  const plain = { line: null, offset: container.scrollTop }
  if (container.scrollTop <= 0) return plain
  const atTop = lastAtTop(container, content.querySelectorAll<HTMLElement>('[data-line]'))
  const block = atTop && blockAtLine(content, atTop.dataset.line!)
  if (!block) return plain
  const { top, height } = block.getBoundingClientRect()
  const offset = container.getBoundingClientRect().top - top
  return {
    line: Number(block.dataset.line),
    offset,
    ratio: offset >= 0 && offset <= height ? offset / height : undefined,
  }
}

// Diagrams and images change the height after the text is there, so the
// position is kept until the reader takes over. Returns a function to stop.
export function restoreScroll(container: HTMLElement, content: HTMLElement, anchor: ScrollAnchor): () => void {
  const apply = () => {
    const block = anchor.line === null ? null : blockAtLine(content, String(anchor.line))
    if (block) {
      const { top, height } = block.getBoundingClientRect()
      const offset = anchor.ratio === undefined ? anchor.offset : anchor.ratio * height
      container.scrollTop += top - container.getBoundingClientRect().top + offset
    } else if (anchor.line === null) {
      container.scrollTop = anchor.offset
    }
  }
  apply()
  // Safari scrolls on from its old position after content is swapped, unless
  // the position really changes once more in a later frame.
  requestAnimationFrame(() => {
    const top = container.scrollTop
    container.scrollTop = top - 1
    container.scrollTop = top
  })

  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(apply)
  const stop = () => {
    observer?.disconnect()
    window.clearTimeout(timer)
    for (const type of USER_INPUT_EVENTS) window.removeEventListener(type, stop, true)
  }
  const timer = window.setTimeout(stop, FOLLOW_MS)
  for (const type of USER_INPUT_EVENTS) window.addEventListener(type, stop, { capture: true, passive: true })
  observer?.observe(content)
  return stop
}

export function headingAtTop(container: HTMLElement, content: HTMLElement): string | null {
  const headings = content.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]')
  return lastAtTop(container, headings)?.id ?? null
}
