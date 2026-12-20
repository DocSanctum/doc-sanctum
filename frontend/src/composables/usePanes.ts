import { computed, ref } from 'vue'
import { useViewerUrl } from './useViewerUrl'
import { mergeSessionWithUrl, readTabSession, writeTabSession } from '../utils/tabSession'
import type { DocumentRef, PaneColor, PaneId, PaneMatch, ScrollPosition, ViewerPaneState, ViewerTab } from '../types'

const MAX_PANES = 2

const DEFAULT_PANE_COLOR: Record<PaneId, PaneColor> = { 1: 'blue', 2: 'amber' }

// 선택 가능한 패널 색상 팔레트 — 색상 원을 클릭하면 이 목록에서 고를 수 있다.
export const PANE_COLOR_OPTIONS: PaneColor[] = ['blue', 'sky', 'amber', 'orange', 'red', 'purple', 'gray']

const PANE_COLOR_CLASSES: Record<
  PaneColor,
  { border: string; bg: string; text: string; tint: string; hover: string; solidHover: string }
> = {
  blue: {
    border: 'border-blue-500 dark:border-blue-400',
    bg: 'bg-blue-500 dark:bg-blue-400',
    text: 'text-blue-500 dark:text-blue-400',
    tint: 'bg-blue-500/10 dark:bg-blue-400/10',
    hover: 'hover:bg-blue-500/15 dark:hover:bg-blue-400/20',
    solidHover: 'hover:bg-blue-600 dark:hover:bg-blue-500',
  },
  amber: {
    border: 'border-amber-500 dark:border-amber-400',
    bg: 'bg-amber-500 dark:bg-amber-400',
    text: 'text-amber-500 dark:text-amber-400',
    tint: 'bg-amber-500/10 dark:bg-amber-400/10',
    hover: 'hover:bg-amber-500/15 dark:hover:bg-amber-400/20',
    solidHover: 'hover:bg-amber-600 dark:hover:bg-amber-500',
  },
  orange: {
    border: 'border-orange-500 dark:border-orange-400',
    bg: 'bg-orange-500 dark:bg-orange-400',
    text: 'text-orange-500 dark:text-orange-400',
    tint: 'bg-orange-500/10 dark:bg-orange-400/10',
    hover: 'hover:bg-orange-500/15 dark:hover:bg-orange-400/20',
    solidHover: 'hover:bg-orange-600 dark:hover:bg-orange-500',
  },
  sky: {
    border: 'border-sky-500 dark:border-sky-400',
    bg: 'bg-sky-500 dark:bg-sky-400',
    text: 'text-sky-500 dark:text-sky-400',
    tint: 'bg-sky-500/10 dark:bg-sky-400/10',
    hover: 'hover:bg-sky-500/15 dark:hover:bg-sky-400/20',
    solidHover: 'hover:bg-sky-600 dark:hover:bg-sky-500',
  },
  red: {
    border: 'border-red-500 dark:border-red-400',
    bg: 'bg-red-500 dark:bg-red-400',
    text: 'text-red-500 dark:text-red-400',
    tint: 'bg-red-500/10 dark:bg-red-400/10',
    hover: 'hover:bg-red-500/15 dark:hover:bg-red-400/20',
    solidHover: 'hover:bg-red-600 dark:hover:bg-red-500',
  },
  purple: {
    border: 'border-purple-500 dark:border-purple-400',
    bg: 'bg-purple-500 dark:bg-purple-400',
    text: 'text-purple-500 dark:text-purple-400',
    tint: 'bg-purple-500/10 dark:bg-purple-400/10',
    hover: 'hover:bg-purple-500/15 dark:hover:bg-purple-400/20',
    solidHover: 'hover:bg-purple-600 dark:hover:bg-purple-500',
  },
  gray: {
    border: 'border-gray-500 dark:border-gray-400',
    bg: 'bg-gray-500 dark:bg-gray-400',
    text: 'text-gray-500 dark:text-gray-400',
    tint: 'bg-gray-500/10 dark:bg-gray-400/10',
    hover: 'hover:bg-gray-500/15 dark:hover:bg-gray-400/20',
    solidHover: 'hover:bg-gray-600 dark:hover:bg-gray-500',
  },
}

export function paneColorClass(color: PaneColor, kind: 'border' | 'bg' | 'text' | 'tint' | 'hover' | 'solidHover'): string {
  return PANE_COLOR_CLASSES[color][kind]
}

const viewerUrl = useViewerUrl()

// The stored shape of a pane. Its visible document is derived from the active tab.
type PaneLayout = Pick<ViewerPaneState, 'id' | 'tabs' | 'activeTabId'>

let nextTabId = 1

function createTab(sourceId: string | null = null, filePath: string | null = null): ViewerTab {
  const doc = sourceId && filePath ? { sourceId, filePath } : null
  return {
    id: nextTabId++,
    sourceId: doc?.sourceId ?? null,
    filePath: doc?.filePath ?? null,
    history: doc ? [doc] : [],
    historyIndex: doc ? 0 : -1,
  }
}

function createPane(id: PaneId, tabs: ViewerTab[] = [createTab()], activeIndex = 0): PaneLayout {
  return { id, tabs, activeTabId: tabs[activeIndex].id }
}

function urlDocument(sourceId: string | null, filePath: string | null) {
  return sourceId && filePath ? { sourceId, filePath } : { sourceId: null, filePath: null }
}

const initialSession = mergeSessionWithUrl(readTabSession(), {
  panes: [
    urlDocument(viewerUrl.getSourceId(), viewerUrl.getFilePath()),
    urlDocument(viewerUrl.getSourceId2(), viewerUrl.getFilePath2()),
  ],
  activePane: viewerUrl.getActivePane(),
})

// 모듈 스코프 싱글턴 상태 — useViewerSettings.ts/useTreeReveal.ts와 동일한 패턴.
// App.vue와 ViewerPane.vue, FileTree.vue가 서로 다른 컴포넌트 트리이므로
// 패널 목록을 전역 공유 상태로 둔다(FR-003 최대 2개, FR-007 최소 1개 유지).
const layout = ref<PaneLayout[]>(
  initialSession.panes.map((pane, i) =>
    createPane(i === 0 ? 1 : 2, pane.tabs.map((tab) => createTab(tab.sourceId, tab.filePath)), pane.activeTab)),
)
const activePaneId = ref<PaneId>(initialSession.activePane)
// Keyed by tab id. Nothing renders from it, so it does not need to be reactive.
const scrollPositions = new Map<number, ScrollPosition>()
// 패널 색상 원을 클릭해 사용자가 직접 바꿀 수 있다 — id별 기본값(파랑/노랑)에서
// 시작하되, 분할을 닫아 패널 1개로 돌아가면 다음에 다시 열 때 헷갈리지 않도록
// 기본값으로 리셋한다(closePane 참고).
const paneColors = ref<Record<PaneId, PaneColor>>({ ...DEFAULT_PANE_COLOR })

const panes = computed<ViewerPaneState[]>(() =>
  layout.value.map((p) => {
    const tab = activeTabOf(p)
    return { ...p, sourceId: tab.sourceId, filePath: tab.filePath }
  }),
)

function activeTabOf(pane: PaneLayout): ViewerTab {
  return pane.tabs.find((tab) => tab.id === pane.activeTabId) ?? pane.tabs[0]
}

function findPane(paneId: PaneId): PaneLayout | undefined {
  return layout.value.find((p) => p.id === paneId)
}

function isSameDocument(a: DocumentRef, b: DocumentRef): boolean {
  return a.sourceId === b.sourceId && a.filePath === b.filePath
}

// Identifies what the reader is looking at, so the heading hash can be
// dropped as soon as it would point into another tab or document.
function visibleKey(): string {
  const pane = findPane(activePaneId.value)
  const tab = pane && activeTabOf(pane)
  return JSON.stringify([tab?.id, tab?.sourceId, tab?.filePath])
}

let lastVisibleKey = visibleKey()

function syncUrl() {
  const pane1 = panes.value.find((p) => p.id === 1) ?? null
  const pane2 = panes.value.find((p) => p.id === 2) ?? null
  viewerUrl.setLocation(pane1?.sourceId ?? null, pane1?.filePath ?? null)
  viewerUrl.setLocation2(pane2?.sourceId ?? null, pane2?.filePath ?? null)
  viewerUrl.setActivePane(pane2 ? activePaneId.value : 1)
}

function saveSession() {
  writeTabSession({
    version: 1,
    activePane: activePaneId.value,
    panes: layout.value.map((pane) => ({
      activeTab: pane.tabs.indexOf(activeTabOf(pane)),
      tabs: pane.tabs.map(({ sourceId, filePath }) => ({ sourceId, filePath })),
    })),
  })
}

// Restored tabs can differ from the address the page was opened with.
syncUrl()
saveSession()

// Every state change ends here so that the URL and the saved tabs always
// match the screen.
function commit() {
  syncUrl()
  saveSession()
  const key = visibleKey()
  if (key === lastVisibleKey) return
  lastVisibleKey = key
  viewerUrl.setHeadingId(null)
}

export function usePanes() {
  function colorOf(paneId: PaneId): PaneColor {
    return paneColors.value[paneId]
  }

  function setPaneColor(paneId: PaneId, color: PaneColor) {
    if (!findPane(paneId)) return
    paneColors.value = { ...paneColors.value, [paneId]: color }
  }

  function paneMatches(sourceId: string, filePath: string): PaneMatch[] {
    return panes.value
      .filter((p) => p.sourceId === sourceId && p.filePath === filePath)
      .map((p) => ({ paneId: p.id, color: colorOf(p.id) }))
  }

  function setActivePane(paneId: PaneId) {
    if (!findPane(paneId) || activePaneId.value === paneId) return
    activePaneId.value = paneId
    commit()
  }

  // pushHistory=false is used by goBack/goForward so replaying a history
  // entry doesn't itself get recorded as a new visit.
  function setPaneDocument(paneId: PaneId, sourceId: string | null, filePath: string | null, pushHistory = true) {
    const pane = findPane(paneId)
    if (!pane) return
    const tab = activeTabOf(pane)
    const doc = sourceId && filePath ? { sourceId, filePath } : null
    if (tab.sourceId !== sourceId || tab.filePath !== filePath) scrollPositions.delete(tab.id)
    tab.sourceId = doc?.sourceId ?? null
    tab.filePath = doc?.filePath ?? null
    if (pushHistory) {
      if (doc) {
        recordVisit(tab, doc)
      } else {
        // Explicitly clearing a tab's document also clears its history —
        // there's nothing left to go back/forward to.
        tab.history = []
        tab.historyIndex = -1
      }
    }
    commit()
  }

  // Appends a visit to the tab's history stack, discarding any forward
  // entries past the current position (standard browser back/forward semantics).
  function recordVisit(tab: ViewerTab, doc: DocumentRef) {
    const current = tab.history[tab.historyIndex]
    if (current && isSameDocument(current, doc)) return
    tab.history = [...tab.history.slice(0, tab.historyIndex + 1), doc]
    tab.historyIndex = tab.history.length - 1
  }

  function canGoBack(paneId: PaneId): boolean {
    const pane = findPane(paneId)
    return !!pane && activeTabOf(pane).historyIndex > 0
  }

  function canGoForward(paneId: PaneId): boolean {
    const pane = findPane(paneId)
    if (!pane) return false
    const { history, historyIndex } = activeTabOf(pane)
    return historyIndex >= 0 && historyIndex < history.length - 1
  }

  function moveInHistory(paneId: PaneId, delta: 1 | -1) {
    const pane = findPane(paneId)
    if (!pane) return
    const tab = activeTabOf(pane)
    tab.historyIndex += delta
    const entry = tab.history[tab.historyIndex]
    setPaneDocument(paneId, entry.sourceId, entry.filePath, false)
  }

  function goBack(paneId: PaneId) {
    if (canGoBack(paneId)) moveInHistory(paneId, -1)
  }

  function goForward(paneId: PaneId) {
    if (canGoForward(paneId)) moveInHistory(paneId, 1)
  }

  function openInActivePane(sourceId: string, filePath: string) {
    setPaneDocument(activePaneId.value, sourceId, filePath)
  }

  function appendTab(pane: PaneLayout, tab: ViewerTab) {
    pane.tabs.push(tab)
    pane.activeTabId = tab.id
    activePaneId.value = pane.id
    commit()
  }

  function addTab(paneId: PaneId) {
    const pane = findPane(paneId)
    if (pane) appendTab(pane, createTab())
  }

  function openInNewTab(sourceId: string, filePath: string) {
    const pane = findPane(activePaneId.value)
    if (!pane) return
    if (activeTabOf(pane).filePath) appendTab(pane, createTab(sourceId, filePath))
    else openInActivePane(sourceId, filePath)
  }

  function activateTab(paneId: PaneId, tabId: number) {
    const pane = findPane(paneId)
    if (!pane?.tabs.some((tab) => tab.id === tabId)) return
    pane.activeTabId = tabId
    activePaneId.value = paneId
    commit()
  }

  // Never leaves a pane without tabs. The right neighbor of a removed active
  // tab takes over, or else the left one.
  function removeTabs(pane: PaneLayout, shouldRemove: (tab: ViewerTab) => boolean) {
    const activeIndex = pane.tabs.findIndex((tab) => tab.id === pane.activeTabId)
    const isKept = (tab: ViewerTab) => !shouldRemove(tab)
    const next = pane.tabs.slice(activeIndex).find(isKept) ?? pane.tabs.slice(0, activeIndex).reverse().find(isKept) ?? createTab()
    pane.tabs.filter(shouldRemove).forEach((tab) => scrollPositions.delete(tab.id))
    const kept = pane.tabs.filter(isKept)
    pane.tabs = kept.length ? kept : [next]
    pane.activeTabId = next.id
  }

  function closeTab(paneId: PaneId, tabId: number) {
    const pane = findPane(paneId)
    if (!pane?.tabs.some((tab) => tab.id === tabId)) return
    if (pane.tabs.length === 1 && layout.value.length > 1) {
      closePane(paneId)
      return
    }
    removeTabs(pane, (tab) => tab.id === tabId)
    commit()
  }

  function findTab(tabId: number): ViewerTab | undefined {
    return layout.value.flatMap((pane) => pane.tabs).find((tab) => tab.id === tabId)
  }

  // A viewer saves while it is going away, when its tab may already be closed
  // or show something else.
  function saveScroll(tabId: number, position: ScrollPosition) {
    const tab = findTab(tabId)
    if (tab?.sourceId === position.sourceId && tab.filePath === position.filePath) scrollPositions.set(tabId, position)
  }

  function savedScroll(tabId: number): ScrollPosition | null {
    return scrollPositions.get(tabId) ?? null
  }

  function canAddPane(): boolean {
    return layout.value.length < MAX_PANES
  }

  function addPane() {
    if (!canAddPane()) return
    layout.value.push(createPane(2))
    activePaneId.value = 2
    commit()
  }

  function closePane(paneId: PaneId) {
    if (layout.value.length <= 1) return
    const remaining = layout.value.find((p) => p.id !== paneId)
    if (!remaining) return
    const closing = findPane(paneId)
    closing?.tabs.forEach((tab) => scrollPositions.delete(tab.id))
    // The surviving pane moves to slot 1 together with its tabs.
    layout.value = [{ ...remaining, id: 1 }]
    activePaneId.value = 1
    paneColors.value = { ...DEFAULT_PANE_COLOR }
    commit()
  }

  function clearSource(sourceId: string) {
    // Panes stay open even when they lose all of their tabs.
    for (const pane of layout.value) {
      removeTabs(pane, (tab) => tab.sourceId === sourceId)
      pane.tabs.forEach((tab) => forgetSource(tab, sourceId))
    }
    commit()
  }

  // Entries that become neighbors with the same document collapse into one,
  // so that going back always changes what is shown.
  function forgetSource(tab: ViewerTab, sourceId: string) {
    const history: DocumentRef[] = []
    let historyIndex = -1
    tab.history.forEach((doc, i) => {
      const last = history[history.length - 1]
      if (doc.sourceId !== sourceId && !(last && isSameDocument(last, doc))) history.push(doc)
      if (i === tab.historyIndex) historyIndex = history.length - 1
    })
    tab.history = history
    tab.historyIndex = historyIndex
  }

  return {
    panes,
    activePaneId,
    colorOf,
    setPaneColor,
    paneMatches,
    setActivePane,
    setPaneDocument,
    openInActivePane,
    addTab,
    openInNewTab,
    activateTab,
    closeTab,
    saveScroll,
    savedScroll,
    canAddPane,
    addPane,
    closePane,
    clearSource,
    canGoBack,
    canGoForward,
    goBack,
    goForward,
  }
}
