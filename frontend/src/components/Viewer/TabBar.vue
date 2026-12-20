<template>
  <div class="tab-bar relative z-30 flex items-stretch shrink-0 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800">
    <div ref="listRef" class="tab-list flex min-w-0 overflow-x-auto" role="tablist" :aria-label="t('viewer.tabs.listLabel')">
      <div
        v-for="tab in items"
        :key="tab.id"
        role="presentation"
        class="tab-item group relative flex items-center shrink-0 max-w-[14rem] border-r border-gray-200 dark:border-gray-700"
        :class="tab.active
          ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100'
          : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'"
        :data-active="tab.active || undefined"
      >
        <span v-if="tab.active" class="absolute inset-x-0 top-0 h-0.5" :class="accentClass" />
        <button
          type="button"
          role="tab"
          class="flex items-center gap-1.5 min-w-0 h-full pl-3 text-xs"
          :class="closable ? 'pr-1' : 'pr-3'"
          :aria-selected="tab.active"
          :title="tab.title"
          @click="activateTab(paneId, tab.id)"
        >
          <span class="truncate">{{ tab.name }}</span>
          <span v-if="tab.hint" class="truncate text-[0.65rem] text-gray-400 dark:text-gray-500">{{ tab.hint }}</span>
        </button>
        <button
          v-if="closable"
          type="button"
          class="tab-close shrink-0 mr-1.5 w-4 h-4 rounded text-[0.6rem] leading-none text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-600 hover:text-gray-700 dark:hover:text-gray-100 focus-visible:opacity-100 group-hover:opacity-100"
          :class="tab.active ? '' : 'opacity-0'"
          :aria-label="t('viewer.tabs.close', { name: tab.name })"
          :title="t('viewer.tabs.close', { name: tab.name })"
          @click="closeTab(paneId, tab.id)"
        >✕</button>
      </div>
    </div>
    <button
      type="button"
      class="tab-add shrink-0 px-2.5 text-sm text-gray-400 hover:text-blue-500"
      :aria-label="t('viewer.tabs.add')"
      :title="t('viewer.tabs.add')"
      @click="addTab(paneId)"
    >+</button>
    <div class="ml-auto flex items-center gap-1.5 shrink-0 px-2 py-1">
      <slot name="actions" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { usePanes, paneColorClass } from '../../composables/usePanes'
import { useSources } from '../../composables/useSources'
import { tabLabels } from '../../utils/tabLabels'
import type { PaneId } from '../../types'

const props = defineProps<{ paneId: PaneId }>()

const { t } = useI18n()
const { panes, colorOf, addTab, activateTab, closeTab } = usePanes()
const { sourcesQuery } = useSources()

const listRef = ref<HTMLElement | null>(null)
const pane = computed(() => panes.value.find((p) => p.id === props.paneId))
const accentClass = computed(() => paneColorClass(colorOf(props.paneId), 'bg'))

function sourceName(sourceId: string): string | undefined {
  return sourcesQuery.data.value?.find((s) => s.id === sourceId)?.name
}

const items = computed(() => {
  const tabs = pane.value?.tabs ?? []
  const labels = tabLabels(tabs, sourceName)
  return tabs.map((tab, i) => {
    const name = labels[i].name ?? t('viewer.tabs.empty')
    const source = tab.sourceId && sourceName(tab.sourceId)
    return {
      id: tab.id,
      active: tab.id === pane.value?.activeTabId,
      name,
      hint: labels[i].hint,
      title: tab.filePath ? [source, tab.filePath].filter(Boolean).join(' / ') : name,
    }
  })
})

// The last empty tab of a single pane stays, so closing it would do nothing.
const closable = computed(() =>
  panes.value.length > 1 || items.value.length > 1 || !!pane.value?.filePath)

// Scrolls only the tab strip, because scrollIntoView() could also move the document.
function showActiveTab() {
  const list = listRef.value
  const tab = list?.querySelector<HTMLElement>('[data-active]')
  if (!list || !tab) return
  const listBox = list.getBoundingClientRect()
  const tabBox = tab.getBoundingClientRect()
  if (tabBox.left < listBox.left) list.scrollLeft += tabBox.left - listBox.left
  else if (tabBox.right > listBox.right) list.scrollLeft += tabBox.right - listBox.right
}

onMounted(showActiveTab)
watch(
  [() => pane.value?.activeTabId, () => pane.value?.filePath, () => items.value.length],
  showActiveTab,
  { flush: 'post' },
)
</script>

<style scoped>
.tab-bar {
  min-height: 2rem;
}
.tab-list {
  scrollbar-width: none;
}
.tab-list::-webkit-scrollbar {
  display: none;
}
</style>
