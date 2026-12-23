import { computed, ref } from 'vue'
import type { PaneId } from '../types'
import { usePanes } from './usePanes'

export const ZEN_SHORTCUT_LABEL = 'Ctrl+Shift+Z'

const zen = ref(false)
// The contents list always starts open in zen mode, whatever the pane's saved choice is.
const zenTocCollapsed = ref(false)

const { panes, activePaneId } = usePanes()
const hasDocument = computed(() =>
  !!panes.value.find((p) => p.id === activePaneId.value)?.filePath)

export function useZenMode() {
  function exitZen() {
    zen.value = false
  }
  function toggleZen() {
    if (!zen.value && !hasDocument.value) return
    zenTocCollapsed.value = false
    zen.value = !zen.value
  }
  function isZenPane(paneId: PaneId): boolean {
    return zen.value && activePaneId.value === paneId
  }
  return { zen, zenTocCollapsed, hasDocument, toggleZen, exitZen, isZenPane }
}

// The physical key is checked, because a Korean input source reports "ㅋ" for Z.
export function isZenShortcut(e: KeyboardEvent): boolean {
  if (e.code !== 'KeyZ' || !e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey || e.repeat) return false
  // The same keys redo an edit in text fields on Windows and Linux.
  const target = e.target
  return !(target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]'))
}
