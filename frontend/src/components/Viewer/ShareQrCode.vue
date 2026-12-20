<template>
  <div class="flex flex-col items-center gap-1.5">
    <svg
      class="share-qr w-40 h-40 rounded bg-white"
      :viewBox="`0 0 ${qr.size} ${qr.size}`"
      shape-rendering="crispEdges"
      role="img"
      :aria-label="t('share.qr.label')"
    >
      <path :d="path" fill="black" />
    </svg>
    <p class="text-xs text-gray-500 dark:text-gray-400 text-center">{{ t('share.qr.hint') }}</p>
    <p v-if="usesLocalName" class="share-qr-local text-xs text-amber-600 dark:text-amber-400 text-center">
      {{ t('share.qr.localNameHint') }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { encode } from 'uqr'

const props = defineProps<{ url: string }>()
const { t } = useI18n()

const qr = computed(() => encode(props.url, { border: 2 }))
const path = computed(() =>
  qr.value.data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x},${y}h1v1h-1z` : '')))
    .join(''),
)
const usesLocalName = computed(() => {
  try {
    return new URL(props.url).hostname.endsWith('.local')
  } catch {
    return false
  }
})
</script>
