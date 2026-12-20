import { describe, it, expect, beforeEach, vi } from 'vitest'

const SESSION_KEY = 'ds-viewer-tabs'

// A fresh module instance stands in for a page load.
async function loadPanes(url = '/') {
  window.history.replaceState(null, '', url)
  vi.resetModules()
  const { usePanes } = await import('../src/composables/usePanes')
  return usePanes()
}

type Panes = Awaited<ReturnType<typeof loadPanes>>

function files(p: Panes, index = 0) {
  return p.panes.value[index].tabs.map((tab) => tab.filePath)
}

function openAll(p: Panes, ...paths: string[]) {
  paths.forEach((path) => p.openInNewTab('s1', path))
}

beforeEach(() => {
  sessionStorage.clear()
})

describe('tabs in one pane', () => {
  it('replaces the document of the active tab instead of adding a tab', async () => {
    const p = await loadPanes()
    p.openInActivePane('s1', 'a.md')
    p.openInActivePane('s1', 'b.md')
    expect(files(p)).toEqual(['b.md'])
  })

  it('adds an empty active tab that receives the next document', async () => {
    const p = await loadPanes()
    p.openInActivePane('s1', 'a.md')
    p.addTab(1)
    expect(files(p)).toEqual(['a.md', null])
    expect(p.panes.value[0].filePath).toBeNull()
    p.openInActivePane('s1', 'b.md')
    expect(files(p)).toEqual(['a.md', 'b.md'])
  })

  it('opens a document in a new last tab and activates it', async () => {
    const p = await loadPanes()
    openAll(p, 'a.md', 'b.md')
    p.activateTab(1, p.panes.value[0].tabs[0].id)
    p.openInNewTab('s1', 'c.md')
    expect(files(p)).toEqual(['a.md', 'b.md', 'c.md'])
    expect(p.panes.value[0].filePath).toBe('c.md')
  })

  it('reuses an empty active tab when opening in a new tab', async () => {
    const p = await loadPanes()
    p.openInNewTab('s1', 'a.md')
    expect(files(p)).toEqual(['a.md'])
  })

  it('activates the right neighbor, then the left one, when closing the active tab', async () => {
    const p = await loadPanes()
    openAll(p, 'a.md', 'b.md', 'c.md')
    const [, b, c] = p.panes.value[0].tabs
    p.activateTab(1, b.id)
    p.closeTab(1, b.id)
    expect(p.panes.value[0].filePath).toBe('c.md')
    p.closeTab(1, c.id)
    expect(p.panes.value[0].filePath).toBe('a.md')
  })

  it('keeps the active tab when closing another one', async () => {
    const p = await loadPanes()
    openAll(p, 'a.md', 'b.md')
    p.closeTab(1, p.panes.value[0].tabs[0].id)
    expect(files(p)).toEqual(['b.md'])
    expect(p.panes.value[0].filePath).toBe('b.md')
  })

  it('leaves one empty tab without history after closing the last one', async () => {
    const p = await loadPanes()
    p.openInActivePane('s1', 'a.md')
    p.openInActivePane('s1', 'b.md')
    p.closeTab(1, p.panes.value[0].activeTabId)
    expect(files(p)).toEqual([null])
    expect(p.canGoBack(1)).toBe(false)
  })

  it('drops the heading hash only when the visible tab or document changes', async () => {
    const p = await loadPanes('/?source=s1&file=a.md#intro')
    expect(window.location.hash).toBe('#intro')
    p.openInActivePane('s1', 'a.md')
    expect(window.location.hash).toBe('#intro')
    p.addTab(1)
    expect(window.location.hash).toBe('')
  })

  it('closes tabs of a deleted source and removes it from other histories', async () => {
    const p = await loadPanes()
    p.openInActivePane('s1', 'a.md')
    p.openInActivePane('gone', 'x.md')
    p.openInActivePane('s1', 'a.md')
    p.openInActivePane('s1', 'b.md')
    p.openInNewTab('gone', 'y.md')
    p.clearSource('gone')
    expect(files(p)).toEqual(['b.md'])
    expect(p.panes.value[0].tabs[0].history.map((d) => d.filePath)).toEqual(['a.md', 'b.md'])
    p.goBack(1)
    expect(p.panes.value[0].filePath).toBe('a.md')
    expect(p.canGoBack(1)).toBe(false)
  })
})

describe('state kept per tab', () => {
  const position = { sourceId: 's1', filePath: 'a.md', line: 12, offset: 5 }

  it('keeps the history of each tab separate', async () => {
    const p = await loadPanes()
    p.openInActivePane('s1', 'a.md')
    p.openInActivePane('s1', 'b.md')
    p.openInNewTab('s1', 'c.md')
    expect(p.canGoBack(1)).toBe(false)
    p.activateTab(1, p.panes.value[0].tabs[0].id)
    p.goBack(1)
    expect(files(p)).toEqual(['a.md', 'c.md'])
  })

  it('remembers a scroll position until the tab shows another document', async () => {
    const p = await loadPanes()
    p.openInActivePane('s1', 'a.md')
    const id = p.panes.value[0].activeTabId
    p.saveScroll(id, position)
    expect(p.savedScroll(id)).toEqual(position)
    p.openInActivePane('s1', 'b.md')
    p.goBack(1)
    expect(p.savedScroll(id)).toBeNull()
  })

  it('ignores a position for a closed tab or another document', async () => {
    const p = await loadPanes()
    openAll(p, 'a.md', 'b.md')
    const [a, b] = p.panes.value[0].tabs.map((tab) => tab.id)
    p.saveScroll(b, position)
    expect(p.savedScroll(b)).toBeNull()
    p.closeTab(1, a)
    p.saveScroll(a, position)
    expect(p.savedScroll(a)).toBeNull()
  })
})

describe('tabs in split view', () => {
  it('keeps existing tabs and starts the new pane with one empty tab', async () => {
    const p = await loadPanes()
    openAll(p, 'a.md', 'b.md')
    p.addPane()
    expect(files(p, 0)).toEqual(['a.md', 'b.md'])
    expect(files(p, 1)).toEqual([null])
    expect(p.activePaneId.value).toBe(2)
  })

  it('does not touch the other pane', async () => {
    const p = await loadPanes()
    openAll(p, 'a.md', 'b.md')
    p.addPane()
    openAll(p, 'c.md', 'd.md')
    p.closeTab(2, p.panes.value[1].tabs[0].id)
    expect(files(p, 0)).toEqual(['a.md', 'b.md'])
    expect(files(p, 1)).toEqual(['d.md'])
  })

  it('activates the pane that owns the selected tab', async () => {
    const p = await loadPanes()
    openAll(p, 'a.md', 'b.md')
    p.addPane()
    p.activateTab(1, p.panes.value[0].tabs[0].id)
    expect(p.activePaneId.value).toBe(1)
    expect(p.panes.value[0].filePath).toBe('a.md')
  })

  it('closes the pane together with its last tab', async () => {
    const p = await loadPanes()
    p.openInActivePane('s1', 'a.md')
    p.addPane()
    p.closeTab(2, p.panes.value[1].activeTabId)
    expect(p.panes.value).toHaveLength(1)
    expect(files(p)).toEqual(['a.md'])
  })

  it('keeps tabs, history and positions of the pane that remains', async () => {
    const p = await loadPanes()
    p.addPane()
    p.openInActivePane('s1', 'c.md')
    p.openInActivePane('s1', 'a.md')
    const id = p.panes.value[1].activeTabId
    p.saveScroll(id, { sourceId: 's1', filePath: 'a.md', line: 3, offset: 0 })
    p.openInNewTab('s1', 'd.md')
    p.closePane(1)
    expect(files(p)).toEqual(['a.md', 'd.md'])
    expect(p.savedScroll(id)).toMatchObject({ line: 3 })
    p.activateTab(1, id)
    p.goBack(1)
    expect(p.panes.value[0].filePath).toBe('c.md')
  })

  it('keeps a pane that loses every tab to a deleted source', async () => {
    const p = await loadPanes()
    p.openInActivePane('s1', 'a.md')
    p.addPane()
    p.openInNewTab('gone', 'x.md')
    p.openInNewTab('gone', 'y.md')
    p.clearSource('gone')
    expect(p.panes.value).toHaveLength(2)
    expect(files(p, 1)).toEqual([null])
  })
})

describe('restoring tabs after a reload', () => {
  async function reload() {
    await new Promise((resolve) => setTimeout(resolve))
    return loadPanes(window.location.pathname + window.location.search + window.location.hash)
  }

  it('restores panes, tab order, active tabs and the active pane', async () => {
    let p = await loadPanes()
    openAll(p, 'a.md', 'b.md', 'c.md')
    p.addPane()
    openAll(p, 'd.md', 'e.md')
    p.activateTab(2, p.panes.value[1].tabs[0].id)
    p.activateTab(1, p.panes.value[0].tabs[1].id)
    p = await reload()
    expect(files(p, 0)).toEqual(['a.md', 'b.md', 'c.md'])
    expect(files(p, 1)).toEqual(['d.md', 'e.md'])
    expect(p.panes.value.map((pane) => pane.filePath)).toEqual(['b.md', 'd.md'])
    expect(p.activePaneId.value).toBe(1)
  })

  it('restores an empty second pane and gives new tabs unused ids', async () => {
    let p = await loadPanes()
    openAll(p, 'a.md', 'b.md')
    p.addPane()
    p = await reload()
    expect(files(p, 1)).toEqual([null])
    expect(p.activePaneId.value).toBe(2)
    p.addTab(1)
    const ids = p.panes.value.flatMap((pane) => pane.tabs.map((tab) => tab.id))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('keeps the heading hash while loading', async () => {
    const p = await loadPanes('/?source=s1&file=a.md')
    p.openInNewTab('s1', 'b.md')
    await new Promise((resolve) => setTimeout(resolve))
    await loadPanes(`${window.location.pathname}${window.location.search}#intro`)
    expect(window.location.hash).toBe('#intro')
  })

  it('opens existing single and split links without a saved session', async () => {
    let p = await loadPanes('/?source=s1&file=a.md')
    expect(p.panes.value.map((pane) => pane.filePath)).toEqual(['a.md'])
    sessionStorage.clear()
    p = await loadPanes('/?source=s1&file=a.md&source2=s2&file2=b.md&activePane=2')
    expect(p.panes.value.map((pane) => pane.filePath)).toEqual(['a.md', 'b.md'])
    expect(p.activePaneId.value).toBe(2)
  })

  it('shows a linked document first and keeps the saved tabs', async () => {
    const before = await loadPanes()
    openAll(before, 'a.md', 'b.md')
    // Lets the first page finish its delayed address update.
    await new Promise((resolve) => setTimeout(resolve))
    const p = await loadPanes('/?source=s1&file=z.md')
    expect(files(p)).toEqual(['a.md', 'b.md', 'z.md'])
    expect(p.panes.value[0].filePath).toBe('z.md')
  })

  it('never puts background tabs in the address', async () => {
    const p = await loadPanes()
    openAll(p, 'hidden.md', 'b.md')
    await new Promise((resolve) => setTimeout(resolve))
    expect(window.location.search).not.toContain('hidden')
    expect(sessionStorage.getItem(SESSION_KEY)).toContain('hidden')
  })
})
