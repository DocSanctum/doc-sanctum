import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mergeSessionWithUrl, readTabSession, writeTabSession, type TabSession } from '../src/utils/tabSession'

const KEY = 'ds-viewer-tabs'
const doc = (filePath: string) => ({ sourceId: 's', filePath })
const empty = { sourceId: null, filePath: null }

function session(overrides: Partial<TabSession> = {}): TabSession {
  return {
    version: 1,
    activePane: 1,
    panes: [{ activeTab: 1, tabs: [doc('a'), doc('b')] }],
    ...overrides,
  }
}

describe('tab session storage', () => {
  beforeEach(() => sessionStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('reads back what was written', () => {
    writeTabSession(session())
    expect(readTabSession()).toEqual(session())
  })

  it.each([
    ['broken JSON', '{'],
    ['null', 'null'],
    ['another version', JSON.stringify({ ...session(), version: 2 })],
    ['no panes', JSON.stringify(session({ panes: [] }))],
    ['three panes', JSON.stringify(session({ panes: Array(3).fill(session().panes[0]) }))],
    ['a pane without tabs', JSON.stringify(session({ panes: [{ activeTab: 0, tabs: [] }] }))],
    ['an active tab out of range', JSON.stringify(session({ panes: [{ activeTab: 2, tabs: [doc('a')] }] }))],
    ['a fractional active tab', JSON.stringify(session({ panes: [{ activeTab: 0.5, tabs: [doc('a')] }] }))],
    ['a missing active pane', JSON.stringify(session({ activePane: 2 }))],
    ['a half-empty tab', JSON.stringify({ ...session(), panes: [{ activeTab: 0, tabs: [{ sourceId: 's', filePath: null }] }] })],
  ])('rejects %s', (_name, stored) => {
    sessionStorage.setItem(KEY, stored)
    expect(readTabSession()).toBeNull()
  })

  it('survives a storage that throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    expect(readTabSession()).toBeNull()
    expect(() => writeTabSession(session())).not.toThrow()
  })
})

describe('mergeSessionWithUrl', () => {
  const url = (first = empty as typeof empty | ReturnType<typeof doc>, second = empty as typeof empty | ReturnType<typeof doc>, activePane: 1 | 2 = 1) =>
    ({ panes: [first, second] as [typeof first, typeof second], activePane })

  it('starts with one empty tab when there is nothing to restore', () => {
    expect(mergeSessionWithUrl(null, url()).panes).toEqual([{ activeTab: 0, tabs: [empty] }])
  })

  it('uses the URL alone without a session', () => {
    const merged = mergeSessionWithUrl(null, url(doc('a'), doc('b'), 2))
    expect(merged.panes.map((p) => p.tabs)).toEqual([[doc('a')], [doc('b')]])
    expect(merged.activePane).toBe(2)
  })

  it('keeps the session when the URL is empty or shows the same documents', () => {
    expect(mergeSessionWithUrl(session(), url())).toEqual(session())
    expect(mergeSessionWithUrl(session(), url(doc('b')))).toEqual(session())
  })

  it('treats a missing second pane in the URL as an empty active tab', () => {
    const split = session({ activePane: 2, panes: [session().panes[0], { activeTab: 0, tabs: [empty] }] })
    expect(mergeSessionWithUrl(split, url(doc('b'), empty, 2))).toEqual(split)
  })

  it('activates a tab that already shows the linked document', () => {
    expect(mergeSessionWithUrl(session(), url(doc('a'))).panes).toEqual([{ activeTab: 0, tabs: [doc('a'), doc('b')] }])
  })

  it('fills an empty active tab with the linked document', () => {
    const saved = session({ panes: [{ activeTab: 1, tabs: [doc('a'), empty] }] })
    expect(mergeSessionWithUrl(saved, url(doc('z'))).panes[0].tabs).toEqual([doc('a'), doc('z')])
  })

  it('appends the linked document otherwise, without changing its input', () => {
    const saved = session()
    expect(mergeSessionWithUrl(saved, url(doc('z'))).panes).toEqual([{ activeTab: 2, tabs: [doc('a'), doc('b'), doc('z')] }])
    expect(saved).toEqual(session())
  })

  it('creates a second pane for a split link and keeps a saved one for a single link', () => {
    expect(mergeSessionWithUrl(session(), url(doc('b'), doc('c'), 2))).toMatchObject({ activePane: 2, panes: [{}, { tabs: [doc('c')] }] })
    const split = session({ activePane: 2, panes: [session().panes[0], { activeTab: 0, tabs: [doc('c')] }] })
    expect(mergeSessionWithUrl(split, url(doc('z')))).toMatchObject({ activePane: 1, panes: [{ activeTab: 2 }, { tabs: [doc('c')] }] })
  })
})
