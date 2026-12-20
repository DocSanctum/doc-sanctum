import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { VueQueryPlugin, QueryClient } from '@tanstack/vue-query'
import TabBar from '../src/components/Viewer/TabBar.vue'
import { usePanes } from '../src/composables/usePanes'
import { i18n } from '../src/i18n'

vi.mock('../src/services/api', () => ({
  api: { getSources: vi.fn().mockResolvedValue([{ id: 's1', name: 'Docs', status: 'active' }]) },
}))

function reset() {
  const { panes, closePane, closeTab } = usePanes()
  if (panes.value.length > 1) closePane(2)
  for (const tab of panes.value[0].tabs) closeTab(1, tab.id)
}

describe('TabBar', () => {
  let wrapper: VueWrapper

  beforeEach(async () => {
    i18n.global.locale.value = 'en'
    reset()
    wrapper = mount(TabBar, {
      props: { paneId: 1 },
      slots: { actions: '<button class="slot-action" />' },
      global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
    })
    await flushPromises()
  })
  afterEach(() => wrapper.unmount())

  const tabs = () => wrapper.findAll('[role="tab"]')

  it('shows a single empty tab that cannot be closed', () => {
    expect(tabs().map((tab) => tab.text())).toEqual(['New tab'])
    expect(wrapper.find('.tab-close').exists()).toBe(false)
    expect(wrapper.find('.slot-action').exists()).toBe(true)
  })

  it('shows file names, full paths and the active tab', async () => {
    usePanes().openInNewTab('s1', 'guide/a.md')
    usePanes().openInNewTab('s1', 'b.md')
    await flushPromises()
    expect(tabs().map((tab) => tab.text())).toEqual(['a.md', 'b.md'])
    expect(tabs()[0].attributes('title')).toBe('Docs / guide/a.md')
    expect(tabs().map((tab) => tab.attributes('aria-selected'))).toEqual(['false', 'true'])
  })

  it('selects a tab and adds a new one', async () => {
    const { panes, openInNewTab } = usePanes()
    openInNewTab('s1', 'a.md')
    openInNewTab('s1', 'b.md')
    await flushPromises()
    await tabs()[0].trigger('click')
    expect(panes.value[0].filePath).toBe('a.md')
    await wrapper.find('.tab-add').trigger('click')
    expect(panes.value[0].tabs).toHaveLength(3)
  })

  it('closes a background tab without selecting it', async () => {
    const { panes, openInNewTab } = usePanes()
    openInNewTab('s1', 'a.md')
    openInNewTab('s1', 'b.md')
    await flushPromises()
    const close = wrapper.findAll('.tab-close')[0]
    expect(close.attributes('aria-label')).toBe('Close a.md')
    await close.trigger('click')
    expect(panes.value[0].tabs.map((tab) => tab.filePath)).toEqual(['b.md'])
    expect(panes.value[0].filePath).toBe('b.md')
  })
})
