import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { VueQueryPlugin, QueryClient } from '@tanstack/vue-query'
import MarkdownViewer from '../src/components/Viewer/MarkdownViewer.vue'
import { usePanes } from '../src/composables/usePanes'
import { useSearchReveal } from '../src/composables/useSearchReveal'
import { useViewerUrl } from '../src/composables/useViewerUrl'
import { api } from '../src/services/api'

vi.mock('../src/services/api', () => ({
  api: { getSources: vi.fn().mockResolvedValue([]), getFileContent: vi.fn(), getAssetUrl: vi.fn() },
}))

vi.mock('mermaid', () => ({
  default: {
    initialize: () => {},
    parse: async () => ({ diagramType: 'flowchart', config: {} }),
    run: async ({ nodes }: { nodes: HTMLElement[] }) => {
      nodes[0].innerHTML = '<svg viewBox="0 0 1000 500"></svg>'
    },
  },
}))

// The viewer settings read localStorage on import, and jsdom may not provide it.
vi.hoisted(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
})

const markdown = '# One\n\nfirst\n\n## Two\n\nsecond\n'

describe('MarkdownViewer in a tab', () => {
  let wrapper: VueWrapper | undefined
  let scrolled: string[]

  beforeEach(() => {
    scrolled = []
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('CSS', { escape: (value: string) => value })
    Element.prototype.scrollIntoView = function () { scrolled.push(this.textContent ?? '') }
    vi.mocked(api.getFileContent).mockResolvedValue(markdown)
    useViewerUrl().setHeadingId(null)
    const { openInActivePane, setPaneDocument } = usePanes()
    setPaneDocument(1, null, null)
    openInActivePane('s1', 'a.md')
  })
  afterEach(() => {
    wrapper?.unmount()
    vi.unstubAllGlobals()
  })

  function mountViewer(scrollContainer = document.createElement('div')) {
    return mount(MarkdownViewer, {
      props: {
        paneId: 1, tabId: usePanes().panes.value[0].activeTabId,
        sourceId: 's1', filePath: 'a.md', scrollContainer,
      },
      global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
    })
  }

  it('shrinks a wide diagram to the pane and zooms it with the buttons', async () => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800)
    vi.mocked(api.getFileContent).mockResolvedValue('```mermaid\ngraph TD\n```\n')
    wrapper = mountViewer()
    await flushPromises()
    await vi.waitFor(() => expect(wrapper!.find('.mermaid > svg').exists()).toBe(true))
    await flushPromises()

    const width = () => wrapper!.find<HTMLElement>('.mermaid').element.style.getPropertyValue('--diagram-width')
    const percent = wrapper.find('[data-diagram-zoom="reset"]')
    expect(width()).toBe('800px')
    expect(percent.text()).toBe('80%')

    await wrapper.find('[data-diagram-zoom="out"]').trigger('click')
    expect(percent.text()).toBe('64%')
    await percent.trigger('click')
    expect(width()).toBe('1000px')
    await wrapper.find('[data-diagram-zoom="fit"]').trigger('click')
    expect(width()).toBe('800px')
    // The fullscreen preview measures these, so zooming must not change them.
    expect(wrapper.find('.mermaid > svg').attributes('width')).toBe('1000')
    vi.restoreAllMocks()
  })

  it('follows the heading in the address when nothing was saved', async () => {
    useViewerUrl().setHeadingId('two')
    wrapper = mountViewer()
    await flushPromises()
    expect(scrolled.some((text) => text.includes('Two'))).toBe(true)
  })

  it('prefers a saved position to the heading in the address', async () => {
    const { panes, saveScroll } = usePanes()
    saveScroll(panes.value[0].activeTabId, { sourceId: 's1', filePath: 'a.md', line: null, offset: 40 })
    useViewerUrl().setHeadingId('two')
    const container = document.createElement('div')
    wrapper = mountViewer(container)
    await flushPromises()
    expect(scrolled).toEqual([])
    expect(container.scrollTop).toBe(40)
  })

  it('saves the position when it goes away, but not while loading', async () => {
    const { panes, savedScroll } = usePanes()
    const tabId = panes.value[0].activeTabId
    let viewer = mountViewer()
    viewer.unmount()
    expect(savedScroll(tabId)).toBeNull()
    viewer = mountViewer()
    await flushPromises()
    viewer.unmount()
    expect(savedScroll(tabId)).toMatchObject({ filePath: 'a.md' })
  })

  it('jumps to a search match only once', async () => {
    useSearchReveal().reveal('s1', 'a.md', 5)
    const viewer = mountViewer()
    await flushPromises()
    expect(scrolled).toHaveLength(1)
    viewer.unmount()
    wrapper = mountViewer()
    await flushPromises()
    expect(scrolled).toHaveLength(1)
  })

  it('leaves the address alone when loading ends after it is gone', async () => {
    let finish!: (text: string) => void
    vi.mocked(api.getFileContent).mockReturnValue(new Promise((resolve) => { finish = resolve }))
    const viewer = mountViewer()
    viewer.unmount()
    useViewerUrl().setHeadingId('other')
    finish(markdown)
    await flushPromises()
    expect(window.location.hash).toBe('#other')
  })

  it('ignores an earlier document that arrives late', async () => {
    let finish!: (text: string) => void
    vi.mocked(api.getFileContent).mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    wrapper = mountViewer()
    vi.mocked(api.getFileContent).mockResolvedValueOnce('newer text')
    await wrapper.setProps({ filePath: 'b.md' })
    await flushPromises()
    finish('older text')
    await flushPromises()
    expect(wrapper.text()).toContain('newer text')
    expect(wrapper.text()).not.toContain('older text')
  })
})
