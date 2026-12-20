import type { PaneId } from '../types'

const STORAGE_KEY = 'ds-viewer-tabs'

export interface SessionTab {
  sourceId: string | null
  filePath: string | null
}

export interface SessionPane {
  activeTab: number
  tabs: SessionTab[]
}

export interface TabSession {
  version: 1
  activePane: PaneId
  panes: SessionPane[]
}

export interface UrlDocuments {
  panes: [SessionTab, SessionTab]
  activePane: PaneId
}

const EMPTY_TAB: SessionTab = { sourceId: null, filePath: null }

function isTab(value: unknown): value is SessionTab {
  const tab = value as SessionTab | null
  if (!tab || typeof tab !== 'object') return false
  if (tab.sourceId === null && tab.filePath === null) return true
  return typeof tab.sourceId === 'string' && typeof tab.filePath === 'string'
}

function isPane(value: unknown): value is SessionPane {
  const pane = value as SessionPane | null
  return !!pane && Array.isArray(pane.tabs) && pane.tabs.every(isTab)
    && Number.isInteger(pane.activeTab) && pane.activeTab >= 0 && pane.activeTab < pane.tabs.length
}

function isSession(value: unknown): value is TabSession {
  const session = value as TabSession | null
  return !!session && session.version === 1 && Array.isArray(session.panes)
    && (session.panes.length === 1 || session.panes.length === 2) && session.panes.every(isPane)
    && (session.activePane === 1 || session.activePane === 2) && session.activePane <= session.panes.length
}

// Storage can be blocked, full or edited by hand, and none of that may stop
// the viewer from working.
export function readTabSession(): TabSession | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null')
    return isSession(value) ? value : null
  } catch {
    return null
  }
}

export function writeTabSession(session: TabSession) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session))
  } catch {
    // The tabs still work, they just will not survive a reload.
  }
}

function isSameTab(a: SessionTab, b: SessionTab): boolean {
  return a.sourceId === b.sourceId && a.filePath === b.filePath
}

function showInPane(pane: SessionPane | undefined, doc: SessionTab): SessionPane {
  if (!pane) return { activeTab: 0, tabs: [doc] }
  if (isSameTab(pane.tabs[pane.activeTab], doc)) return pane
  const existing = pane.tabs.findIndex((tab) => isSameTab(tab, doc))
  if (existing >= 0) return { ...pane, activeTab: existing }
  if (!pane.tabs[pane.activeTab].filePath) {
    return { ...pane, tabs: pane.tabs.map((tab, i) => (i === pane.activeTab ? doc : tab)) }
  }
  return { activeTab: pane.tabs.length, tabs: [...pane.tabs, doc] }
}

// Documents named in the URL always win, so that a link shows what it points
// to, while the saved tabs stay available around them.
export function mergeSessionWithUrl(saved: TabSession | null, url: UrlDocuments): TabSession {
  if (saved) {
    const urlIsEmpty = url.panes.every((doc) => !doc.filePath)
    const urlMatches = url.panes.every((doc, i) => {
      const pane = saved.panes[i]
      return isSameTab(doc, pane ? pane.tabs[pane.activeTab] : EMPTY_TAB)
    })
    if (urlIsEmpty || urlMatches) return saved
  }

  const [doc1, doc2] = url.panes
  const base: SessionPane[] = saved?.panes ?? [{ activeTab: 0, tabs: [EMPTY_TAB] }]
  const panes = [doc1.filePath ? showInPane(base[0], doc1) : base[0]]
  if (doc2.filePath) panes.push(showInPane(base[1], doc2))
  else if (base[1]) panes.push(base[1])
  return { version: 1, activePane: panes.length === 2 ? url.activePane : 1, panes }
}
