import { ref } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import { api } from '../services/api'
import type { SearchMatch, SearchWarning, SearchMode, SemanticMatch } from '../types'

// macOS uses ⌘K, Windows/Linux uses Ctrl+K — shared by the search button
// tooltip and the palette hint text (App.vue, CommandPalette.vue). The
// platform never changes during a session, so compute it once at module load.
const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform)
export const searchShortcutLabel = isMac ? '⌘K' : 'Ctrl+K'

// Module-scope singleton state — same pattern as usePanes.ts/useTreeReveal.ts.
// The search-open button (App.vue) and the palette itself (CommandPalette.vue)
// live in different component trees, so the search session state
// (data-model.md SearchSession) is kept as shared global state.
const isOpen = ref(false)
const query = ref('')
// FR-010: the last-picked mode persists across opening/closing the palette
// within the same session, so it's kept alongside the rest of this
// module-scope singleton state rather than reset in close().
const mode = ref<SearchMode>('keyword')
const results = ref<SearchMatch[]>([])
const warnings = ref<SearchWarning[]>([])
const totalDocuments = ref(0)
const truncated = ref(false)
const loading = ref(false)
const semanticResults = ref<SemanticMatch[]>([])
const semanticWarnings = ref<SearchWarning[]>([])
const semanticLoading = ref(false)
const activeIndex = ref(0)

// Tokenized so a slow, older request can't overwrite results from a newer one.
let requestToken = 0
let semanticRequestToken = 0

function clearSemantic() {
  semanticRequestToken++
  semanticResults.value = []
  semanticWarnings.value = []
  semanticLoading.value = false
}

async function runSearch(q: string) {
  const trimmed = q.trim()
  clearSemantic()
  // FR-013: don't send a request at all when the query is empty or whitespace-only.
  if (!trimmed) {
    requestToken++
    results.value = []
    truncated.value = false
    warnings.value = []
    loading.value = false
    return
  }
  const token = ++requestToken
  loading.value = true
  try {
    const res = await api.search(trimmed)
    if (token !== requestToken) return
    results.value = res.matches
    totalDocuments.value = res.total_documents
    truncated.value = res.truncated
    warnings.value = res.warnings
    // Similar documents are more useful than an empty list. Loading stays on
    // until they arrive, so "no results" does not flash in between.
    if (!res.matches.length && mode.value === 'keyword') await runSemanticSearch(trimmed)
  } catch {
    if (token !== requestToken) return
    results.value = []
    truncated.value = false
    warnings.value = []
  } finally {
    if (token === requestToken) loading.value = false
  }
}

async function runSemanticSearch(q: string) {
  const trimmed = q.trim()
  // FR-011: same rule as keyword mode — no request for an empty/whitespace-only query.
  if (!trimmed) {
    clearSemantic()
    return
  }
  const token = ++semanticRequestToken
  semanticLoading.value = true
  try {
    const res = await api.semanticSearch(trimmed)
    if (token !== semanticRequestToken) return
    semanticResults.value = res.results
    semanticWarnings.value = res.warnings
  } catch {
    if (token !== semanticRequestToken) return
    semanticResults.value = []
    semanticWarnings.value = []
  } finally {
    if (token === semanticRequestToken) semanticLoading.value = false
  }
}

// A mode switch during the delay already searched in the new mode, so a late
// call for the old mode must not run and clear those results.
const debouncedRunSearch = useDebounceFn((q: string) => {
  if (mode.value === 'keyword') return runSearch(q)
}, 250)
const debouncedRunSemanticSearch = useDebounceFn((q: string) => {
  if (mode.value === 'semantic') return runSemanticSearch(q)
}, 250)

export function useSearch() {
  function setQuery(value: string) {
    query.value = value
    activeIndex.value = 0
    if (mode.value === 'keyword') debouncedRunSearch(value)
    else debouncedRunSemanticSearch(value)
  }

  // FR-009: switching modes keeps the current query text and re-runs the
  // search under the newly selected mode's logic right away — this is a
  // discrete tab click, not typing, so it isn't debounced like setQuery().
  function setMode(next: SearchMode) {
    if (mode.value === next) return
    mode.value = next
    activeIndex.value = 0
    if (next === 'keyword') runSearch(query.value)
    else runSemanticSearch(query.value)
  }

  function open() {
    isOpen.value = true
  }

  function close() {
    isOpen.value = false
    query.value = ''
    results.value = []
    truncated.value = false
    warnings.value = []
    loading.value = false
    clearSemantic()
    activeIndex.value = 0
    requestToken++
  }

  return {
    isOpen,
    query,
    mode,
    results,
    warnings,
    totalDocuments,
    truncated,
    loading,
    semanticResults,
    semanticWarnings,
    semanticLoading,
    activeIndex,
    setQuery,
    setMode,
    open,
    close,
  }
}
