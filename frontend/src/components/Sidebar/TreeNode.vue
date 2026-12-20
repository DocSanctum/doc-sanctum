<template>
  <ul class="pl-3">
    <li v-if="node.is_dir">
      <button
        class="flex items-center gap-1 text-xs text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white w-full text-left py-0.5"
        @click="open = !open"
      >
        <span>{{ open ? '▾' : '▸' }}</span>
        <span class="font-medium">{{ node.name }}</span>
        <span
          v-if="!open && folderErrorCount"
          class="index-error-badge ml-auto pr-1 text-amber-500"
          :title="t('sidebar.treeNode.indexError.folder', { count: folderErrorCount })"
        >⚠</span>
      </button>
      <div v-if="open">
        <TreeNode
          v-for="child in node.children ?? []"
          :key="child.path"
          :node="child"
          :source-id="sourceId"
          :reveal-path="revealPath"
          :reveal-token="revealToken"
          @select-file="$emit('select-file', $event)"
          @open-in-new-tab="$emit('open-in-new-tab', $event)"
        />
      </div>
    </li>
    <li v-else class="group flex items-center">
      <button
        ref="fileBtn"
        class="flex items-center gap-1.5 text-xs flex-1 min-w-0 text-left py-0.5 px-1 rounded truncate text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white"
        :class="[{ 'tree-reveal-flash': flashing }, activeMatchTint, activePaneHoverClass]"
        @click="$emit('select-file', node.path)"
      >
        <span v-if="matches.length" class="flex items-center gap-0.5 shrink-0">
          <span
            v-for="m in matches"
            :key="m.paneId"
            class="pane-match-dot inline-block rounded-full"
            :class="[paneColorClass(m.color, 'bg'), m.paneId === activePaneId ? 'w-2 h-2' : 'w-1.5 h-1.5']"
            :title="m.paneId === activePaneId
              ? t('sidebar.treeNode.paneOpenActive', { paneId: m.paneId })
              : t('sidebar.treeNode.paneOpen', { paneId: m.paneId })"
          />
        </span>
        <span class="truncate" :class="{ 'text-gray-400 dark:text-gray-500': fileError }">{{ node.name }}</span>
        <span
          v-if="fileError"
          class="index-error-badge ml-auto shrink-0 pr-1 text-amber-500"
          :title="fileErrorTitle"
        >⚠</span>
      </button>
      <button
        v-if="!isPdf"
        type="button"
        class="open-in-new-tab shrink-0 w-4 text-xs leading-none text-gray-400 hover:text-blue-500 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        :title="t('sidebar.treeNode.openInNewTab')"
        :aria-label="`${node.name} — ${t('sidebar.treeNode.openInNewTab')}`"
        @click="$emit('open-in-new-tab', node.path)"
      >+</button>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import type { TreeNode as TreeNodeType } from '../../types'
import { usePanes, paneColorClass } from '../../composables/usePanes'
import { countErrorsUnder, useIndexErrors } from '../../composables/useIndexErrors'

const props = defineProps<{
  node: TreeNodeType
  sourceId: string
  revealPath?: string | null
  revealToken?: number
}>()
defineEmits<{ 'select-file': [path: string]; 'open-in-new-tab': [path: string] }>()

const { t } = useI18n()
// PDFs open outside the app, so they never get a tab.
const isPdf = computed(() => props.node.path.toLowerCase().endsWith('.pdf'))
const { paneMatches, activePaneId, colorOf } = usePanes()
const matches = computed(() => paneMatches(props.sourceId, props.node.path))
// 활성 패널에 열려 있는 문서는 트리에서도 한 번 더 눈에 띄어야, 트리 클릭이
// 어디로 반영될지 예측하기 쉽다(FR-004/FR-012 연장선) — 점 크기와 함께
// 행 배경에 옅은 색 틴트를 준다.
const activeMatch = computed(() => matches.value.find((m) => m.paneId === activePaneId.value))
const activeMatchTint = computed(() => (activeMatch.value ? paneColorClass(activeMatch.value.color, 'tint') : ''))
// mouseover 시 배경색을 현재 활성 패널의 색으로 보여줘서, 트리를 클릭하면
// 어느 패널에 반영될지 hover만으로도 미리 알 수 있게 한다.
const activePaneHoverClass = computed(() => paneColorClass(colorOf(activePaneId.value), 'hover'))

const indexErrors = useIndexErrors()
const fileError = computed(() => (props.node.is_dir ? undefined : indexErrors.value.get(props.node.path)))
const fileErrorTitle = computed(() =>
  fileError.value
    ? `${t(`sidebar.treeNode.indexError.${fileError.value.kind}`)}\n${fileError.value.message}`
    : undefined,
)
// Shown only on a collapsed folder, so a hidden failure is still noticed.
const folderErrorCount = computed(() =>
  props.node.is_dir ? countErrorsUnder(indexErrors.value, props.node.path) : 0,
)

const open = ref(true)
const fileBtn = ref<HTMLButtonElement | null>(null)
const flashing = ref(false)

watch(
  () => props.revealToken,
  async () => {
    const target = props.revealPath
    if (!target) return

    if (props.node.is_dir) {
      if (target === props.node.path || target.startsWith(`${props.node.path}/`)) {
        open.value = true
      }
      return
    }

    if (target === props.node.path) {
      await nextTick()
      fileBtn.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      flashing.value = true
      window.setTimeout(() => {
        flashing.value = false
      }, 1200)
    }
  },
  // 트리 소스를 전환하면(다른 패널 클릭 → 다른 저장소 문서로 reveal) 트리 데이터가
  // 비동기로 새로 로드된 뒤에야 이 노드들이 마운트된다. immediate가 없으면 그 사이
  // reveal() 호출로 이미 바뀐 토큰을 놓쳐 아무 반응도 하지 않는다 — 마운트 시점에
  // 현재 revealPath를 한 번 더 확인해 이 레이스를 없앤다.
  { immediate: true }
)
</script>

<style scoped>
.tree-reveal-flash {
  animation: tree-reveal-flash 1.2s ease-out;
}
@keyframes tree-reveal-flash {
  0%,
  40% {
    background-color: rgba(59, 130, 246, 0.35);
  }
  100% {
    background-color: transparent;
  }
}
</style>
