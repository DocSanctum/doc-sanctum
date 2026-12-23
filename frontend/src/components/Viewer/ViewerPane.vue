<template>
  <div
    class="viewer-pane relative flex flex-col h-full min-w-0 border-2 rounded transition-colors"
    :class="isActive ? paneBorderClass : 'border-transparent'"
    @click="activate"
    @focusin="activate"
  >
    <TabBar :pane-id="paneId">
      <template #actions>
        <button
          type="button"
          class="pane-toolbar-btn"
          :disabled="!canGoBack(paneId)"
          :title="t('viewer.pane.backTitle')"
          @click.stop="goBack(paneId)"
        >←</button>
        <button
          type="button"
          class="pane-toolbar-btn"
          :disabled="!canGoForward(paneId)"
          :title="t('viewer.pane.forwardTitle')"
          @click.stop="goForward(paneId)"
        >→</button>
        <span ref="colorPickerWrapperRef" class="relative inline-block">
          <button
            type="button"
            class="block w-2.5 h-2.5 rounded-full cursor-pointer"
            :class="paneBgClass"
            :title="t('viewer.pane.changeColorTitle', { paneId })"
            @click.stop="showColorPicker = !showColorPicker"
          />
          <div v-if="showColorPicker" class="pane-color-picker absolute right-0 top-full mt-1.5 flex gap-1 p-1.5 rounded-lg shadow-lg" @click.stop>
            <button
              v-for="c in colorOptions"
              :key="c"
              type="button"
              class="w-4 h-4 rounded-full cursor-pointer"
              :class="[paneColorClass(c, 'bg'), c === colorOf(paneId) ? 'pane-color-swatch-selected' : '']"
              :title="c"
              @click="selectColor(c)"
            />
          </div>
        </span>
        <button
          v-if="pane.filePath"
          type="button"
          class="pane-toolbar-btn"
          :aria-pressed="inZen"
          :aria-label="zenTitle"
          :title="zenTitle"
          @click.stop="onZenClick"
        >⛶</button>
        <button
          v-if="showAddButton"
          type="button"
          class="pane-toolbar-btn"
          :title="t('viewer.pane.splitViewTitle')"
          @click.stop="addPane()"
        >⧉ {{ t('viewer.pane.splitView') }}</button>
        <button
          v-if="showCloseButton"
          type="button"
          class="pane-toolbar-btn"
          :title="t('viewer.pane.closeTitle')"
          @click.stop="closePane(paneId)"
        >✕</button>
      </template>
    </TabBar>
    <div class="relative flex flex-col flex-1 min-h-0">
      <ReadingProgressBar v-if="pane.sourceId && pane.filePath" :container="() => scrollRef" :color="colorOf(paneId)" />
      <div ref="scrollRef" class="viewer-pane-scroll flex-1 overflow-y-auto min-h-0 outline-none" :tabindex="inZen ? -1 : undefined">
        <MarkdownViewer
          v-if="pane.sourceId && pane.filePath"
          :key="pane.activeTabId"
          :pane-id="paneId"
          :tab-id="pane.activeTabId"
          :scroll-container="scrollRef"
          :source-id="pane.sourceId"
          :file-path="pane.filePath"
          :active="isActive"
          @navigate="onNavigate"
        />
        <EmptyState v-else />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { onClickOutside } from '@vueuse/core'
import type { PaneColor, PaneId } from '../../types'
import { usePanes, paneColorClass, PANE_COLOR_OPTIONS } from '../../composables/usePanes'
import { useZenMode, ZEN_SHORTCUT_LABEL } from '../../composables/useZenMode'
import MarkdownViewer from './MarkdownViewer.vue'
import EmptyState from './EmptyState.vue'
import ReadingProgressBar from './ReadingProgressBar.vue'
import TabBar from './TabBar.vue'

const props = defineProps<{ paneId: PaneId }>()

const { t } = useI18n()
const {
  panes,
  activePaneId,
  colorOf,
  setPaneColor,
  setActivePane,
  setPaneDocument,
  canAddPane,
  addPane,
  closePane,
  canGoBack,
  canGoForward,
  goBack,
  goForward,
} = usePanes()

const pane = computed(() => panes.value.find((p) => p.id === props.paneId)!)
const isActive = computed(() => activePaneId.value === props.paneId)
const paneBorderClass = computed(() => paneColorClass(colorOf(props.paneId), 'border'))
const paneBgClass = computed(() => paneColorClass(colorOf(props.paneId), 'bg'))
const { toggleZen, isZenPane } = useZenMode()
const inZen = computed(() => isZenPane(props.paneId))
const zenTitle = computed(() => inZen.value
  ? t('viewer.pane.exitZenTitle')
  : t('viewer.pane.zenTitle', { shortcut: ZEN_SHORTCUT_LABEL }))
const showAddButton = computed(() => !inZen.value && panes.value.length === 1 && canAddPane())
const showCloseButton = computed(() => !inZen.value && panes.value.length > 1)

const scrollRef = ref<HTMLElement | null>(null)

// Focus moves to the document, so the arrow and page keys scroll it right away.
watch(inZen, (on) => { if (on) scrollRef.value?.focus({ preventScroll: true }) }, { flush: 'post' })

function onZenClick() {
  activate()
  toggleZen()
}

const colorOptions = PANE_COLOR_OPTIONS
const showColorPicker = ref(false)
const colorPickerWrapperRef = ref<HTMLElement | null>(null)
onClickOutside(colorPickerWrapperRef, () => { showColorPicker.value = false })

function selectColor(color: PaneColor) {
  setPaneColor(props.paneId, color)
  showColorPicker.value = false
}

function activate() {
  setActivePane(props.paneId)
}

// MarkdownViewer resolves the link target, so the path is already
// normalized and relative to the source root.
function onNavigate(path: string) {
  const current = pane.value
  if (!current.sourceId) return
  setPaneDocument(props.paneId, current.sourceId, path)
}
</script>

<style scoped>
.pane-toolbar-btn {
  font-size: 0.7rem;
  color: #9ca3af;
  background: rgba(255, 255, 255, 0.6);
  border: 1px solid rgba(148, 163, 184, 0.4);
  cursor: pointer;
  padding: 0.15rem 0.45rem;
  border-radius: 6px;
}
:root.dark .pane-toolbar-btn {
  background: rgba(17, 24, 39, 0.6);
}
.pane-toolbar-btn:hover,
.pane-toolbar-btn:focus-visible {
  color: #3b82f6;
  border-color: #3b82f6;
}
.pane-toolbar-btn:disabled {
  opacity: 0.35;
  cursor: default;
}
.pane-toolbar-btn:disabled:hover {
  color: #9ca3af;
  border-color: rgba(148, 163, 184, 0.4);
}
.pane-color-picker {
  background: white;
  border: 1px solid rgba(148, 163, 184, 0.4);
}
:root.dark .pane-color-picker {
  background: #111827;
}
.pane-color-swatch-selected {
  box-shadow: 0 0 0 2px white, 0 0 0 3.5px rgba(107, 114, 128, 0.8);
}
:root.dark .pane-color-swatch-selected {
  box-shadow: 0 0 0 2px #111827, 0 0 0 3.5px rgba(209, 213, 219, 0.8);
}
</style>
