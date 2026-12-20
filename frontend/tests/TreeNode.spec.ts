import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import TreeNode from '../src/components/Sidebar/TreeNode.vue'
import { usePanes } from '../src/composables/usePanes'

function resetPanes() {
  const { panes, closePane, setPaneDocument } = usePanes()
  if (panes.value.length > 1) closePane(panes.value[1].id)
  setPaneDocument(1, null, null)
}

const leafNode = { path: 'a.md', name: 'a.md', is_dir: false }

describe('TreeNode pane color indicators', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/')
    resetPanes()
  })

  it('renders no indicator when the file is not open in any pane', () => {
    const wrapper = mount(TreeNode, { props: { node: leafNode, sourceId: 'src-1' } })
    expect(wrapper.findAll('.pane-match-dot')).toHaveLength(0)
  })

  it('renders one indicator with the pane color when open in a single pane', () => {
    const { openInActivePane } = usePanes()
    openInActivePane('src-1', 'a.md')

    const wrapper = mount(TreeNode, { props: { node: leafNode, sourceId: 'src-1' } })
    const dots = wrapper.findAll('.pane-match-dot')
    expect(dots).toHaveLength(1)
    expect(dots[0].classes()).toContain('bg-blue-500')
  })

  it('renders two indicators when the same file is open in both panes', () => {
    const { openInActivePane, addPane, setActivePane } = usePanes()
    openInActivePane('src-1', 'a.md')
    addPane()
    setActivePane(2)
    openInActivePane('src-1', 'a.md')

    const wrapper = mount(TreeNode, { props: { node: leafNode, sourceId: 'src-1' } })
    const dots = wrapper.findAll('.pane-match-dot')
    expect(dots).toHaveLength(2)
    expect(dots[0].classes()).toContain('bg-blue-500')
    expect(dots[1].classes()).toContain('bg-amber-500')
  })

  it('does not show an indicator for a different file path', () => {
    const { openInActivePane } = usePanes()
    openInActivePane('src-1', 'a.md')

    const wrapper = mount(TreeNode, { props: { node: { ...leafNode, path: 'b.md' }, sourceId: 'src-1' } })
    expect(wrapper.findAll('.pane-match-dot')).toHaveLength(0)
  })

  it('emphasizes the indicator and tints the row for the active pane, not the inactive one', () => {
    const { openInActivePane, addPane, setActivePane } = usePanes()
    openInActivePane('src-1', 'a.md')
    addPane()
    setActivePane(2)
    openInActivePane('src-1', 'a.md')
    // pane 2 (amber) is active; switch focus back to pane 1 (blue)
    setActivePane(1)

    const wrapper = mount(TreeNode, { props: { node: leafNode, sourceId: 'src-1' } })
    const dots = wrapper.findAll('.pane-match-dot')
    expect(dots[0].classes()).toContain('w-2') // active (pane 1)
    expect(dots[1].classes()).toContain('w-1.5') // inactive (pane 2)
    expect(wrapper.find('button').classes()).toContain('bg-blue-500/10')
  })
})

describe('TreeNode new tab button', () => {
  const folder = {
    path: 'docs', name: 'docs', is_dir: true,
    children: [
      { path: 'docs/a.md', name: 'a.md', is_dir: false },
      { path: 'docs/b.PDF', name: 'b.PDF', is_dir: false },
    ],
  }

  it('exists only for documents that open in the app', () => {
    const wrapper = mount(TreeNode, { props: { node: folder, sourceId: 's1' } })
    expect(wrapper.findAll('.open-in-new-tab')).toHaveLength(1)
  })

  it('reports the path through parent folders without selecting the file', async () => {
    const wrapper = mount(TreeNode, { props: { node: folder, sourceId: 's1' } })
    await wrapper.find('.open-in-new-tab').trigger('click')
    expect(wrapper.emitted('open-in-new-tab')).toEqual([['docs/a.md']])
    expect(wrapper.emitted('select-file')).toBeUndefined()
  })
})
