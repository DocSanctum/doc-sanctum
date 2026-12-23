<template>
  <div class="markdown-viewer-layout flex">
    <div class="markdown-viewer px-8 py-8 max-w-4xl mx-auto flex-1 min-w-0">
      <div v-if="loading" class="text-gray-400 text-sm">{{ t('viewer.markdownViewer.loading') }}</div>
      <div v-else-if="fetchError" class="text-red-400 text-sm">{{ fetchError }}</div>
      <template v-else>
        <Breadcrumb :path="filePath" :source-root="sourceRoot" :source-id="sourceId" />
        <div v-if="frontMatter" class="front-matter" data-testid="front-matter">
          <div v-if="frontMatter.tags.length" class="front-matter-tags">
            <span v-for="tag in frontMatter.tags" :key="tag" class="front-matter-tag">#{{ tag }}</span>
          </div>
          <details v-if="frontMatter.fields.length" class="front-matter-fields">
            <summary>{{ t('viewer.markdown.properties', { count: frontMatter.fields.length }) }}</summary>
            <dl>
              <template v-for="field in frontMatter.fields" :key="field.key">
                <dt>{{ field.key }}</dt>
                <dd>{{ field.value }}</dd>
              </template>
            </dl>
          </details>
        </div>
        <div
          ref="contentRef"
          class="prose dark:prose-invert max-w-none"
          :class="[fontSize !== 'base' ? `prose-${fontSize}` : '', { 'show-line-numbers': lineNumbers }]"
          @click="handleClick"
          v-html="rendered"
        />
      </template>
    </div>
    <TableOfContents
      v-if="!loading && !fetchError"
      :pane-id="paneId"
      :entries="toc.entries.value"
      :active-id="toc.activeId.value"
      class="toc-column hidden lg:block"
      :class="{ 'toc-column--collapsed': isTocCollapsed(paneId) }"
      @select="scrollToHeading"
    />
  </div>
  <ZoomLightbox
    v-if="lightbox"
    :svg="lightbox.svg"
    :image-src="lightbox.imageSrc"
    :alt="lightbox.alt"
    @close="lightbox = null"
  />
</template>

<script setup lang="ts">
import { ref, watch, computed, nextTick, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import DOMPurify from 'dompurify'
import { useClipboard, useEventListener, useResizeObserver } from '@vueuse/core'
import { api } from '../../services/api'
import { useMarkdown } from '../../composables/useMarkdown'
import { useViewerSettings } from '../../composables/useViewerSettings'
import { useTheme } from '../../composables/useTheme'
import { useToc } from '../../composables/useToc'
import { useViewerUrl } from '../../composables/useViewerUrl'
import { useSearchReveal } from '../../composables/useSearchReveal'
import { useSources } from '../../composables/useSources'
import { usePanes } from '../../composables/usePanes'
import { useZenMode } from '../../composables/useZenMode'
import { isExternalUrl, parseInternalDocLink, resolveDocPath } from '../../utils/docLinks'
import { extractFrontMatter, toFrontMatterView } from '../../utils/frontMatter'
import { sanitizeMarkdownHtml } from '../../utils/sanitizeMarkdown'
import { diagramScale, nextDiagramZoom, type DiagramZoom } from '../../utils/diagramZoom'
import { mermaidConfig } from '../../utils/mermaidTheme'
import { drawDiagram } from '../../utils/mermaidRenderer'
import { diagramFileName, downloadBlob, exportDiagram, type DiagramFormat } from '../../utils/diagramExport'
import { captureScroll, headingAtTop, restoreScroll } from '../../utils/scrollAnchor'
import type { PaneId } from '../../types'
import TableOfContents from './TableOfContents.vue'
import Breadcrumb from './Breadcrumb.vue'
import ZoomLightbox from './ZoomLightbox.vue'

const props = withDefaults(
  defineProps<{
    paneId: PaneId
    tabId: number
    sourceId: string
    filePath: string
    scrollContainer?: HTMLElement | null
    active?: boolean
  }>(),
  { active: true, scrollContainer: null }
)
const emit = defineEmits<{ navigate: [path: string] }>()

const { t } = useI18n()
const { render } = useMarkdown()
const { fontSize, isTocCollapsed, lineNumbers } = useViewerSettings()
const { theme } = useTheme()
const { getHeadingId, setHeadingId, buildPermalink } = useViewerUrl()
const { copy, isSupported: clipboardSupported } = useClipboard({ legacy: true, copiedDuring: 1500 })
const { revealTarget, revealToken, clearReveal } = useSearchReveal()
const { saveScroll, savedScroll } = usePanes()
const { isZenPane } = useZenMode()
const { sourcesQuery } = useSources()

const sourceRoot = computed(
  () => sourcesQuery.data.value?.find((s) => s.id === props.sourceId)?.path
)

const raw = ref('')
const loading = ref(false)
const fetchError = ref('')
const contentRef = ref<HTMLElement | null>(null)
const toc = useToc(contentRef)

// 문서 전환/최초 로드 복원 중에는 useToc의 "첫 헤딩 기본 활성화" 부작용이
// URL 해시(퍼머링크로 들어온 값)를 덮어쓰지 않도록 스크롤스파이→URL 동기화를 잠시 멈춘다.
let suppressHashSync = false

// Heading requested by an in-pane link like "other.md#section". It is applied
// once that document finishes loading, since switching documents clears the hash.
let pendingHeadingId: string | null = null

// Relative image paths would otherwise resolve against the app's own URL,
// so they are pointed at the backend endpoint that serves source images.
function resolveImageSrc(src: string): string | null {
  if (isExternalUrl(src)) return null
  const path = resolveDocPath(props.filePath, src)
  return path ? api.getAssetUrl(props.sourceId, path) : null
}

const parsed = computed(() => extractFrontMatter(raw.value))
const frontMatter = computed(() => {
  const data = parsed.value.data
  if (!data) return null
  const view = toFrontMatterView(data)
  return view.tags.length || view.fields.length ? view : null
})

const rendered = computed(() => sanitizeMarkdownHtml(render(parsed.value.body), resolveImageSrc))

// Mermaid diagrams render on the client, outside the markdown-it → DOMPurify
// pipeline: useMarkdown.ts emits a plain `<div class="mermaid">source</div>`
// (mermaid.js's own convention) and this walks the DOM after each render to
// turn those into SVG.
async function renderMermaidBlocks() {
  if (!contentRef.value) return
  const blocks = Array.from(contentRef.value.querySelectorAll<HTMLElement>('.mermaid-block .mermaid'))
  if (blocks.length === 0) return
  const dark = theme.value !== 'light'
  const { fontFamily } = getComputedStyle(document.body)
  for (const el of blocks) {
    // The hidden <code> sibling always holds the original source, so a
    // previous run's SVG output can be discarded and re-parsed from scratch
    // — needed both to retry after an edit and to re-render when the app
    // theme changes.
    const source = el.closest('.mermaid-block')?.querySelector('code')?.textContent ?? ''
    // A re-render (e.g. after a theme change) keeps the old diagram's height
    // while the new one draws, so the page does not jump.
    const previousHeight = el.querySelector('svg') ? el.offsetHeight : 0
    if (previousHeight) el.style.minHeight = `${previousHeight}px`
    el.removeAttribute('data-processed')
    el.classList.remove('mermaid-error')
    el.textContent = source
    try {
      await drawDiagram(
        source,
        (ownTheme) => mermaidConfig(dark, fontFamily, Boolean(ownTheme)),
        (mermaid) => mermaid.run({ nodes: [el] })
      )
      // mermaid defaults every diagram type to useMaxWidth: true, which sets
      // width="100%" on the SVG so it shrinks (text included) to fit a
      // narrow reading pane instead of staying legible. Re-pointing the SVG
      // at its own viewBox size (what useMaxWidth: false would produce)
      // keeps it at native size and lets the .mermaid-block's overflow-x:
      // auto scroll it horizontally instead — without having to opt every
      // one of mermaid's ~25 diagram-specific config namespaces out
      // individually.
      const svg = el.querySelector('svg')
      const viewBox = svg?.getAttribute('viewBox')?.split(/\s+/).map(Number)
      if (svg && viewBox?.length === 4) {
        svg.setAttribute('width', String(viewBox[2]))
        svg.setAttribute('height', String(viewBox[3]))
        const block = el.closest<HTMLElement>('.mermaid-block')
        if (block) applyDiagramZoom(block)
      }
    } catch {
      el.textContent = source
      el.classList.add('mermaid-error')
      el.setAttribute('data-mermaid-error-label', t('viewer.markdown.mermaidError'))
    } finally {
      el.style.minHeight = ''
    }
  }
}

// Keyed by block element, so a choice survives a theme re-render and is
// dropped once the document is rendered again.
const diagramZooms = new WeakMap<HTMLElement, DiagramZoom>()

function currentDiagramScale(block: HTMLElement): number | null {
  const scroller = block.querySelector<HTMLElement>('.mermaid-block-scroll')
  const width = Number(block.querySelector('.mermaid > svg')?.getAttribute('width'))
  if (!scroller || !width) return null
  return diagramScale(diagramZooms.get(block) ?? 'auto', width, scroller.clientWidth)
}

// The size goes through a CSS variable, so the SVG keeps its native width
// and height for the fullscreen preview to measure.
function applyDiagramZoom(block: HTMLElement) {
  const scale = currentDiagramScale(block)
  const diagram = block.querySelector<HTMLElement>('.mermaid')
  if (scale === null || !diagram) return
  const width = Number(diagram.querySelector('svg')?.getAttribute('width'))
  diagram.style.setProperty('--diagram-width', `${width * scale}px`)
  const percent = block.querySelector('[data-diagram-zoom="reset"]')
  if (percent) percent.textContent = `${Math.round(scale * 100)}%`
}

function changeDiagramZoom(block: HTMLElement, action: string | undefined) {
  const scale = currentDiagramScale(block)
  const next = scale === null ? null : nextDiagramZoom(action, scale)
  const scroller = block.querySelector<HTMLElement>('.mermaid-block-scroll')
  if (next === null || !scroller) return
  // Whatever is in the middle of a scrolled diagram stays in the middle.
  const center = (scroller.scrollLeft + scroller.clientWidth / 2) / scroller.scrollWidth
  diagramZooms.set(block, next)
  applyDiagramZoom(block)
  scroller.scrollLeft = center * scroller.scrollWidth - scroller.clientWidth / 2
}

useResizeObserver(contentRef, () => {
  contentRef.value?.querySelectorAll<HTMLElement>('.mermaid-block').forEach(applyDiagramZoom)
})

// Fullscreen preview reuses the already-rendered SVG (outerHTML, not the
// original mermaid source) so it doesn't need a second mermaid.run() call —
// same reasoning as the copy button reusing the hidden <code> sibling.
const lightbox = ref<{ svg?: string; imageSrc?: string; alt?: string } | null>(null)

function openMermaidFullscreen(block: HTMLElement) {
  const svg = block.querySelector('svg')
  if (!svg) return
  // mermaid renders diagram/label text as HTML inside <foreignObject>, which
  // DOMPurify's svg profile strips by default (a common XSS vector for
  // arbitrary SVG) — ADD_TAGS opts it back in for this already-mermaid-
  // generated markup, or every node/edge label would render as an empty box.
  lightbox.value = {
    svg: DOMPurify.sanitize(svg.outerHTML, {
      USE_PROFILES: { svg: true, svgFilters: true },
      ADD_TAGS: ['foreignObject'],
    }),
  }
}

// Images wrapped in a link keep the link's behavior instead of enlarging.
function openImageLightbox(img: HTMLImageElement): boolean {
  if (img.closest('a') || !img.currentSrc) return false
  lightbox.value = { imageSrc: img.currentSrc, alt: img.alt }
  return true
}

// Rewrites rendered <a> tags so native browser gestures (ctrl/cmd+click,
// middle-click, right-click "open in new tab") work correctly: external
// links get a real target="_blank"/rel attribute pair instead of relying on
// JS to reopen them, and internal Markdown links get their href swapped for
// a real, navigable permalink URL (the resolved path and heading are kept in
// data attributes for handleClick's in-pane fast-navigation).
function rewriteAnchors() {
  if (!contentRef.value) return
  const anchors = contentRef.value.querySelectorAll<HTMLAnchorElement>('a')
  for (const a of anchors) {
    if (a.classList.contains('header-anchor')) continue
    const href = a.getAttribute('href') ?? ''
    if (href.startsWith('http://') || href.startsWith('https://')) {
      a.setAttribute('target', '_blank')
      a.setAttribute('rel', 'noopener noreferrer')
      continue
    }
    if (href.startsWith('#')) continue
    const link = parseInternalDocLink(props.filePath, href)
    if (link) {
      a.dataset.internalPath = link.path
      a.dataset.internalHeading = link.headingId
      a.setAttribute('href', buildPermalink(props.sourceId, link.path, link.headingId))
    }
  }
}

watch(rendered, () => nextTick(() => { renderMermaidBlocks(); rewriteAnchors() }))
watch(theme, () => nextTick(() => renderMermaidBlocks()))

// A slow request can finish after another document or tab took over, and it
// must not touch the content or the address anymore.
let latestLoad = 0
let stopRestoring: (() => void) | null = null

onBeforeUnmount(() => {
  latestLoad++
  stopRestoring?.()
  if (!props.scrollContainer || !contentRef.value) return
  const { sourceId, filePath } = props
  saveScroll(props.tabId, { sourceId, filePath, ...captureScroll(props.scrollContainer, contentRef.value) })
})

// Zen mode changes the text width, so the reading position is taken before
// the layout changes (hence the sync flush) and put back afterwards.
watch(() => isZenPane(props.paneId), async () => {
  const container = props.scrollContainer
  if (!container || !contentRef.value) return
  const loadId = latestLoad
  stopRestoring?.()
  const anchor = captureScroll(container, contentRef.value)
  await nextTick()
  if (loadId !== latestLoad || !contentRef.value) return
  stopRestoring = restoreScroll(container, contentRef.value, anchor)
}, { flush: 'sync' })

async function load() {
  if (!props.sourceId || !props.filePath) return
  const thisLoad = ++latestLoad
  stopRestoring?.()
  loading.value = true
  fetchError.value = ''
  suppressHashSync = true
  try {
    const content = await api.getFileContent(props.sourceId, props.filePath)
    if (thisLoad !== latestLoad) return
    raw.value = content
  } catch (e: any) {
    if (thisLoad !== latestLoad) return
    fetchError.value = e.message ?? t('viewer.markdownViewer.notFound')
    pendingHeadingId = null
    loading.value = false
    suppressHashSync = false
    return
  }
  // contentRef는 loading이 false가 되어야 마운트되므로, 헤딩을 조회하는
  // restoreScrollFromUrl()/toc.refresh()보다 먼저 loading을 내려야 한다.
  // 스크롤 복원은 반드시 toc.refresh()(=IntersectionObserver 관찰 시작)보다
  // 먼저 실행해야 한다 — observe() 호출 직후 발생하는 최초 콜백은 "관찰을
  // 시작한 시점"의 레이아웃을 기준으로 판정하므로, 관찰 시작 후에 스크롤하면
  // 그 초기 콜백이 스크롤 이전(문서 맨 위) 상태를 활성 헤딩으로 오판해
  // 되돌려버린다.
  loading.value = false
  await nextTick()
  if (thisLoad !== latestLoad) return
  // 여러 패널이 동시에 열려 있을 때 URL 해시는 활성 패널 하나만 소유한다
  // (research.md #4) — 비활성 패널은 해시를 읽지도 쓰지도 않는다.
  const linkedHeading = pendingHeadingId
  pendingHeadingId = null
  const container = props.scrollContainer
  const saved = linkedHeading || hasPendingReveal() ? null : savedScroll(props.tabId)
  let restoredHeading: string | null = null
  if (linkedHeading) {
    scrollToHeadingInstant(linkedHeading)
  } else if (saved && container && contentRef.value) {
    stopRestoring = restoreScroll(container, contentRef.value, saved)
    restoredHeading = headingAtTop(container, contentRef.value)
  } else {
    if (container) container.scrollTop = 0
    if (props.active) restoreScrollFromUrl()
  }
  await toc.refresh(linkedHeading ?? (saved ? restoredHeading : props.active ? getHeadingId() : null))
  if (thisLoad !== latestLoad) return
  const currentHeading = linkedHeading ?? restoredHeading
  if (currentHeading && props.active) setHeadingId(currentHeading)
  suppressHashSync = false
  // If the document was just opened by picking a search result (008-search),
  // apply any reveal signal that hasn't been handled yet — since load() is
  // async, the watch(revealToken, ...) below can run before the content
  // actually renders, so check again here once loading finishes to close
  // that race.
  tryApplyPendingReveal()
}

watch(() => [props.sourceId, props.filePath], load, { immediate: true })

watch(toc.activeId, (id) => {
  if (suppressHashSync || !id || !props.active) return
  setHeadingId(id)
})

// 패널이 새로 활성화되면, 그 시점의 활성 헤딩으로 해시 소유권을 즉시 넘겨받는다.
watch(
  () => props.active,
  (isActive) => {
    if (isActive && toc.activeId.value) setHeadingId(toc.activeId.value)
  }
)

function restoreScrollFromUrl() {
  const headingId = getHeadingId()
  if (headingId) scrollToHeadingInstant(headingId)
}

function scrollToHeadingInstant(headingId: string) {
  const target = contentRef.value?.querySelector<HTMLElement>(`#${CSS.escape(headingId)}`)
  target?.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'start' })
}

function scrollToHeading(id: string) {
  const target = contentRef.value?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
  target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  toc.activeId.value = id
  setHeadingId(id)
}

// Finds the block element with the closest data-line (as set by
// useMarkdown.ts) at or before the target line — i.e. the element that
// actually contains that line. Candidates are in DOM order == source order,
// so the last one that still satisfies the condition is the answer.
function scrollToLine(lineNumber: number) {
  if (!contentRef.value) return
  const candidates = contentRef.value.querySelectorAll<HTMLElement>('[data-line]')
  let target: HTMLElement | null = null
  for (const el of candidates) {
    if (Number(el.dataset.line) <= lineNumber) target = el
    else break
  }
  if (!target) return
  target.scrollIntoView({ behavior: 'smooth', block: 'center' })
  target.classList.add('search-match-flash')
  window.setTimeout(() => target?.classList.remove('search-match-flash'), 1200)
}

function hasPendingReveal(): boolean {
  const target = revealTarget.value
  return props.active && target?.sourceId === props.sourceId && target.filePath === props.filePath
}

function tryApplyPendingReveal() {
  const target = revealTarget.value
  if (!target || !contentRef.value) return
  // Check whether the reveal signal is actually meant for the document this
  // pane is showing right now. Since the target carries sourceId/filePath,
  // this is safe to check regardless of whether load() is still in flight
  // (MarkdownViewer just mounting) or the same document was already open and
  // load() never re-ran.
  if (!hasPendingReveal()) return
  stopRestoring?.()
  scrollToLine(target.lineNumber)
  clearReveal()
}

// immediate: reveal() may have already been called (and revealToken already
// incremented) before this component mounted and this watch was registered
// (the same race useTreeReveal.ts's reveal-token handles) — check once more
// at mount time to close that race.
watch(
  revealToken,
  () => {
    // Skip here if load() is in flight (switching to a different document) —
    // its own completion will call tryApplyPendingReveal() once more.
    if (loading.value) return
    nextTick(() => tryApplyPendingReveal())
  },
  { immediate: true }
)

function flashFeedback(el: HTMLElement, ok: boolean, message = ok ? t('common.copied') : t('common.copyFailed')) {
  const original = el.textContent
  el.textContent = message
  el.classList.add(ok ? 'copy-ok' : 'copy-fail')
  window.setTimeout(() => {
    el.textContent = original
    el.classList.remove(ok ? 'copy-ok' : 'copy-fail')
  }, 1500)
}

async function copyToClipboard(el: HTMLElement, text: string) {
  if (!clipboardSupported.value) {
    flashFeedback(el, false)
    return
  }
  try {
    await copy(text)
    flashFeedback(el, true)
  } catch {
    flashFeedback(el, false)
  }
}

async function saveDiagram(block: HTMLElement, format: DiagramFormat) {
  const menu = block.querySelector<HTMLDetailsElement>('.mermaid-save')
  const label = menu?.querySelector<HTMLElement>('summary')
  menu?.removeAttribute('open')
  const blocks = Array.from(contentRef.value?.querySelectorAll('.mermaid-block') ?? [])
  const fileName = diagramFileName(props.filePath, blocks.indexOf(block), format)
  try {
    const source = block.querySelector('code')?.textContent ?? ''
    downloadBlob(await exportDiagram(source, format), fileName)
  } catch {
    if (label) flashFeedback(label, false, t('viewer.markdown.saveFailed'))
  }
}

// An open save menu closes when the reader clicks anywhere else.
useEventListener(document, 'click', (e) => {
  contentRef.value?.querySelectorAll('.mermaid-save[open]').forEach((menu) => {
    if (!menu.contains(e.target as Node)) menu.removeAttribute('open')
  })
})

function handleClick(e: MouseEvent) {
  const target = e.target as HTMLElement

  const copyBtn = target.closest('.code-copy-btn') as HTMLElement | null
  if (copyBtn) {
    e.preventDefault()
    const code = copyBtn.closest('.code-block')?.querySelector('code')?.textContent ?? ''
    copyToClipboard(copyBtn, code)
    return
  }

  const fullscreenBtn = target.closest('.mermaid-fullscreen-btn') as HTMLElement | null
  if (fullscreenBtn) {
    e.preventDefault()
    const block = fullscreenBtn.closest('.mermaid-block') as HTMLElement | null
    if (block) openMermaidFullscreen(block)
    return
  }

  const saveBtn = target.closest<HTMLElement>('[data-diagram-save]')
  if (saveBtn) {
    e.preventDefault()
    const block = saveBtn.closest<HTMLElement>('.mermaid-block')
    if (block) saveDiagram(block, saveBtn.dataset.diagramSave === 'svg' ? 'svg' : 'png')
    return
  }

  const zoomBtn = target.closest<HTMLElement>('.mermaid-zoom-btn')
  if (zoomBtn) {
    e.preventDefault()
    const block = zoomBtn.closest<HTMLElement>('.mermaid-block')
    if (block) changeDiagramZoom(block, zoomBtn.dataset.diagramZoom)
    return
  }

  if (target instanceof HTMLImageElement && openImageLightbox(target)) {
    e.preventDefault()
    return
  }

  const permalinkAnchor = target.closest('a.header-anchor') as HTMLElement | null
  if (permalinkAnchor) {
    e.preventDefault()
    const heading = permalinkAnchor.closest('h1, h2, h3, h4, h5, h6') as HTMLElement | null
    if (heading?.id) {
      const url = buildPermalink(props.sourceId, props.filePath, heading.id)
      copyToClipboard(permalinkAnchor, url)
    }
    return
  }

  const anchor = target.closest('a')
  if (!anchor) return

  // Modifier-key clicks, middle-click, and "open link in new tab" must fall
  // through to the browser's native handling — rewriteAnchors() has already
  // given the anchor a real target/href for that to work correctly.
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return

  // Checked before the external-URL test, because rewriteAnchors() gives
  // internal links an absolute permalink href that also starts with http.
  const internalPath = anchor.dataset.internalPath
  if (internalPath) {
    e.preventDefault()
    const headingId = anchor.dataset.internalHeading || null
    if (internalPath === props.filePath) {
      if (headingId) scrollToHeading(headingId)
      return
    }
    pendingHeadingId = headingId
    emit('navigate', internalPath)
  }
}
</script>

<style>
/* Layout: content + TOC column */
.markdown-viewer-layout {
  min-height: 100%;
}

/* Break at word/phrase boundaries for Korean text instead of mid-syllable;
   overflow-wrap still allows unbreakable tokens (long URLs) to wrap so they
   don't overflow the pane. Reset inside code, which needs its own
   monospace-preserving behavior instead. */
.prose {
  word-break: keep-all;
  overflow-wrap: break-word;
}
.prose pre,
.prose code {
  word-break: normal;
  overflow-wrap: normal;
}
.toc-column {
  width: 14rem;
  flex-shrink: 0;
  padding: 2rem 1.5rem 2rem 0;
}
.toc-column--collapsed {
  width: auto;
  padding-right: 0.5rem;
}

/* Code blocks */
.prose .code-block {
  position: relative;
  margin: 1.5rem 0;
}
/* One scrolling container for the whole block (numbers + code together),
   instead of two independently laid out columns kept in sync by matching
   CSS values across them. Each source line is now a single .code-line row
   (below) containing both its number and its code as flex siblings, so the
   browser lays them out together — there's nothing left that can drift
   apart from sub-pixel rounding, font substitution, or browser zoom, since
   there's only one row box being measured, not two.
   `.hljs` is applied here (not on a nested <pre>) so the active code-theme
   stylesheet's `.hljs { background; color }` rule paints the container
   directly; `.code-line`/`.code-line-number` below relay it downward via
   `background: inherit` so the sticky number gutter (see below) matches
   whatever theme is active without hardcoding a color here. */
.prose .code-block-body {
  overflow-x: auto;
  border-radius: 8px;
  padding: 1.25rem 0;
  font-family: 'Fira Code', 'Cascadia Code', ui-monospace, monospace;
  font-size: 0.875rem;
  line-height: 1.3125rem;
  /* Thin themed horizontal scrollbar for long lines, matching
     .viewer-pane-scroll in style.css instead of the browser default. */
  scrollbar-width: thin;
  scrollbar-color: #d1d5db transparent;
}
.prose-sm .code-block-body {
  font-size: 0.75rem;
  line-height: 1.125rem;
}
.prose-lg .code-block-body {
  font-size: 1rem;
  line-height: 1.5rem;
}
.prose .code-block-body::-webkit-scrollbar {
  height: 8px;
}
.prose .code-block-body::-webkit-scrollbar-track {
  background: transparent;
}
.prose .code-block-body::-webkit-scrollbar-thumb {
  background: #d1d5db;
  border-radius: 4px;
}
.prose .code-block-body::-webkit-scrollbar-thumb:hover {
  background: #9ca3af;
}
:root.dark .prose .code-block-body {
  scrollbar-color: #374151 transparent;
}
:root.dark .prose .code-block-body::-webkit-scrollbar-thumb {
  background: #374151;
}
:root.dark .prose .code-block-body::-webkit-scrollbar-thumb:hover {
  background: #4b5563;
}
:root.dark .prose .code-block-body { border: 1px solid #30363d; }
/* Light mode intentionally overrides whatever background the active
   light hljs theme (github/atom-one-light/xcode) ships with, for a
   consistent app-gray look; dark mode keeps each dark theme's own
   background as-is. Higher specificity than the injected `.hljs` rule
   (which is a bare class selector) wins regardless of stylesheet order. */
:root:not(.dark) .prose .code-block-body { border: 1px solid #d1d5db; background: #f3f4f6; }

.prose .code-line {
  display: flex;
  background: inherit;
}
.prose .code-line-content {
  white-space: pre;
  padding: 0 1.5rem;
}
/* Sticky, not a separate scroll container: stays pinned to the left edge of
   .code-block-body's scrollport while .code-line-content scrolls under it,
   so numbers and code can never end up in different scroll positions.
   `background: inherit` relays .code-line's (itself relayed from
   .code-block-body) background so scrolled-under code doesn't show through. */
.prose .code-line-number {
  display: none;
  position: sticky;
  left: 0;
  z-index: 1;
  flex-shrink: 0;
  min-width: 3ch;
  padding: 0 0.75rem 0 1.25rem;
  text-align: right;
  user-select: none;
  color: #6b7280;
  background: inherit;
}
.prose.show-line-numbers .code-line-number {
  display: inline-block;
}
.prose.show-line-numbers .code-line-content {
  padding-left: 0;
}

/* Mermaid diagrams: useMarkdown.ts emits <div class="mermaid">source</div>
   here; MarkdownViewer.vue renders it into SVG client-side after mount.
   The overflow-x: auto container is .mermaid-block-scroll, an inner wrapper
   around just the diagram — not .mermaid-block itself — so
   .mermaid-block-actions (a non-scrolling sibling) stays pinned to the
   corner instead of panning away with the diagram on horizontal scroll. */
/* The taller top padding keeps the buttons from covering the diagram. */
.prose .mermaid-block {
  padding: 2.75rem 1.5rem 1.5rem;
  border-radius: 8px;
}
:root.dark .prose .mermaid-block { border: 1px solid #30363d; background: #161b22; }
:root:not(.dark) .prose .mermaid-block { border: 1px solid #d1d5db; background: #f9fafb; }
.prose .mermaid-block-scroll {
  display: flex;
  overflow-x: auto;
  /* Thin themed horizontal scrollbar, matching .code-block-body instead of
     the browser default (most visible on Windows, where non-overlay
     scrollbars render as an opaque white bar by default). */
  scrollbar-width: thin;
  scrollbar-color: #d1d5db transparent;
}
.prose .mermaid-block-scroll::-webkit-scrollbar {
  height: 8px;
}
.prose .mermaid-block-scroll::-webkit-scrollbar-track {
  background: transparent;
}
.prose .mermaid-block-scroll::-webkit-scrollbar-thumb {
  background: #d1d5db;
  border-radius: 4px;
}
.prose .mermaid-block-scroll::-webkit-scrollbar-thumb:hover {
  background: #9ca3af;
}
:root.dark .prose .mermaid-block-scroll {
  scrollbar-color: #374151 transparent;
}
:root.dark .prose .mermaid-block-scroll::-webkit-scrollbar-thumb {
  background: #374151;
}
:root.dark .prose .mermaid-block-scroll::-webkit-scrollbar-thumb:hover {
  background: #4b5563;
}
/* Auto margins center a narrow diagram, but unlike justify-content: center
   they never push a wide one's left edge out of scroll reach. */
.prose .mermaid-block .mermaid {
  margin: 0 auto;
}
/* Mermaid sets an inline max-width, which would stop zooming in at 100%. */
.prose .mermaid-block .mermaid > svg {
  width: var(--diagram-width);
  max-width: none !important;
  height: auto;
}
/* Until mermaid swaps in the SVG, the raw source is hidden behind a quiet
   placeholder instead of flashing on screen. */
.prose .mermaid-block .mermaid:not([data-processed]):not(.mermaid-error) {
  position: relative;
  height: 8rem;
  color: transparent;
  white-space: pre;
  overflow: hidden;
}
.prose .mermaid-block .mermaid:not([data-processed]):not(.mermaid-error)::after {
  content: attr(data-loading-label);
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #9ca3af;
  font-size: 0.8rem;
  animation: mermaid-pending 1.4s ease-in-out infinite;
}
@keyframes mermaid-pending {
  0%, 100% { opacity: 0.4; }
  50% { opacity: 1; }
}
.prose .mermaid-error {
  font-family: 'Fira Code', 'Cascadia Code', ui-monospace, monospace;
  font-size: 0.8em;
  white-space: pre-wrap;
  color: #ef4444;
}
.prose .mermaid-error::before {
  content: attr(data-mermaid-error-label);
  display: block;
  margin-bottom: 0.5rem;
  font-weight: 600;
}

/* Mermaid blocks show the copy button plus a fullscreen button, sharing one
   flex wrapper (see useMarkdown.ts) instead of each being independently
   absolutely-positioned, so .code-copy-btn's own position/top/right reset
   to let the wrapper place it. */
.prose .mermaid-block-actions {
  position: absolute;
  top: 0.5rem;
  right: 0.5rem;
  display: flex;
  gap: 0.4rem;
}
.prose .mermaid-block-actions .code-copy-btn {
  position: static;
}
.prose .mermaid-fullscreen-btn,
.prose .mermaid-save-btn,
.prose .mermaid-zoom-btn {
  font-size: 0.7rem;
  padding: 0.2rem 0.55rem;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.4);
  background: rgba(255, 255, 255, 0.08);
  color: #9ca3af;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s ease;
}
.prose .code-block:hover .mermaid-fullscreen-btn,
.prose .code-block:hover .mermaid-zoom-btn,
.prose .code-block:hover .mermaid-save-btn,
.prose .mermaid-save[open] .mermaid-save-btn,
.prose .mermaid-save-btn:focus-visible,
.prose .mermaid-zoom-btn:focus-visible,
.prose .mermaid-fullscreen-btn:focus-visible {
  opacity: 1;
}
.prose .mermaid-fullscreen-btn:hover,
.prose .mermaid-save-btn:hover,
.prose .mermaid-zoom-btn:hover {
  color: #3b82f6;
  border-color: #3b82f6;
}
.prose .mermaid-zoom-btn[data-diagram-zoom="reset"] {
  min-width: 3.2rem;
  font-variant-numeric: tabular-nums;
}
/* The menu drops below its button, over the diagram. */
.prose .mermaid-save { position: relative; }
.prose .mermaid-save-btn {
  list-style: none;
  user-select: none;
}
.prose .mermaid-save-btn::-webkit-details-marker { display: none; }
.prose .mermaid-save-btn.copy-fail { color: #f87171; }
.prose .mermaid-save-menu {
  position: absolute;
  top: calc(100% + 0.25rem);
  right: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  min-width: 100%;
  overflow: hidden;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.4);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
  font-size: 0.75rem;
}
.prose .mermaid-save-menu button { padding: 0.35rem 0.9rem; }
:root.dark .prose .mermaid-save-menu { background: #161b22; color: #e5e7eb; }
:root:not(.dark) .prose .mermaid-save-menu { background: #ffffff; color: #1f2937; }
.prose .mermaid-save-menu button:hover,
.prose .mermaid-save-menu button:focus-visible {
  background: #3b82f6;
  color: #ffffff;
}
/* There is nothing to zoom or save until the diagram has been drawn. */
.prose .mermaid-block:not(:has(.mermaid > svg)) .mermaid-save,
.prose .mermaid-block:not(:has(.mermaid > svg)) .mermaid-zoom-btn {
  display: none;
}

/* Language label in the corner; it gives way to the copy button on hover. */
.prose .code-lang {
  position: absolute;
  top: 0.55rem;
  right: 0.75rem;
  z-index: 2;
  font-size: 0.7rem;
  color: #6b7280;
  pointer-events: none;
  transition: opacity 0.15s ease;
}
.prose .code-block:hover .code-lang,
.prose .code-block:focus-within .code-lang {
  opacity: 0;
}

/* Images open in the zoom lightbox, unless they are inside a link. */
.prose img { cursor: zoom-in; }
.prose a img { cursor: pointer; }

.prose .code-copy-btn {
  z-index: 3;
  position: absolute;
  top: 0.5rem;
  right: 0.5rem;
  font-size: 0.7rem;
  padding: 0.2rem 0.55rem;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.4);
  background: rgba(255, 255, 255, 0.08);
  color: #9ca3af;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s ease;
}
.prose .code-block:hover .code-copy-btn,
.prose .code-copy-btn:focus-visible {
  opacity: 1;
}
.prose .code-copy-btn:hover {
  color: #3b82f6;
  border-color: #3b82f6;
}
.prose .code-copy-btn.copy-ok { color: #22c55e; border-color: #22c55e; opacity: 1; }
.prose .code-copy-btn.copy-fail { color: #ef4444; border-color: #ef4444; opacity: 1; }

/* Heading permalink */
.prose .header-anchor {
  margin-left: 0.4em;
  opacity: 0;
  text-decoration: none;
  font-weight: 400;
  color: #6b7280;
  transition: opacity 0.15s ease;
}
.prose h1:hover .header-anchor,
.prose h2:hover .header-anchor,
.prose h3:hover .header-anchor,
.prose h4:hover .header-anchor,
.prose h5:hover .header-anchor,
.prose h6:hover .header-anchor,
.prose .header-anchor:focus-visible {
  opacity: 1;
}
.prose .header-anchor.copy-ok { opacity: 1; color: #22c55e; }
.prose .header-anchor.copy-fail { opacity: 1; color: #ef4444; }

/* Inline code */
:root.dark .prose :not(pre) > code {
  background: #1f2937;
  border: 1px solid #374151;
  color: #e5e7eb;
}
:root:not(.dark) .prose :not(pre) > code {
  background: #f3f4f6;
  border: 1px solid #d1d5db;
  color: #1f2937;
}
.prose :not(pre) > code {
  border-radius: 4px;
  padding: 0.15em 0.4em;
  font-size: 0.875em;
  font-family: 'Fira Code', 'Cascadia Code', ui-monospace, monospace;
}
.prose :not(pre) > code::before,
.prose :not(pre) > code::after {
  content: none;
}

/* Table: keep the table's own natural width and let it scroll horizontally
   rather than squeezing columns, so wide tables don't break the pane layout
   (especially in narrow split-view panes). */
.prose table {
  display: block;
  width: max-content;
  max-width: 100%;
  overflow-x: auto;
  border-collapse: collapse;
  font-size: 0.9em;
  /* Thin themed horizontal scrollbar for wide tables, matching
     .prose .code-block-body instead of the browser default. */
  scrollbar-width: thin;
  scrollbar-color: #d1d5db transparent;
}
.prose table::-webkit-scrollbar {
  height: 8px;
}
.prose table::-webkit-scrollbar-track {
  background: transparent;
}
.prose table::-webkit-scrollbar-thumb {
  background: #d1d5db;
  border-radius: 4px;
}
.prose table::-webkit-scrollbar-thumb:hover {
  background: #9ca3af;
}
:root.dark .prose table {
  scrollbar-color: #374151 transparent;
}
:root.dark .prose table::-webkit-scrollbar-thumb {
  background: #374151;
}
:root.dark .prose table::-webkit-scrollbar-thumb:hover {
  background: #4b5563;
}
:root.dark .prose thead th { background: #1f2937; border-bottom: 2px solid #374151; }
:root:not(.dark) .prose thead th { background: #f9fafb; border-bottom: 2px solid #e5e7eb; }
:root.dark .prose th, :root.dark .prose td { border: 1px solid #374151; }
:root:not(.dark) .prose th, :root:not(.dark) .prose td { border: 1px solid #e5e7eb; }
.prose th, .prose td { padding: 0.6rem 0.9rem; }
:root.dark .prose tbody tr:hover { background: #1a2233; }
:root:not(.dark) .prose tbody tr:hover { background: #f9fafb; }

/* Task list */
.prose .task-list-item {
  list-style: none;
  padding-left: 0;
}
.prose .task-list-item input[type="checkbox"] {
  margin-right: 0.5rem;
  accent-color: #3b82f6;
}

/* Footnotes */
.prose .footnotes {
  border-top: 1px solid #e5e7eb;
  margin-top: 2rem;
  padding-top: 1rem;
  font-size: 0.85em;
  color: #6b7280;
}
:root.dark .prose .footnotes { border-top-color: #374151; color: #9ca3af; }

/* Search reveal (008-search) — same pattern as TreeNode.vue's tree-reveal-flash */
.prose .search-match-flash {
  animation: search-match-flash 1.2s ease-out;
}
@keyframes search-match-flash {
  0%,
  40% {
    background-color: rgba(59, 130, 246, 0.35);
  }
  100% {
    background-color: transparent;
  }
}

/* Front matter */
.front-matter {
  margin: 0.75rem 0 1.5rem;
  font-size: 0.8rem;
}
.front-matter-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin-bottom: 0.5rem;
}
.front-matter-tag {
  padding: 0.1rem 0.55rem;
  border-radius: 9999px;
  color: #2563eb;
  background: #eff6ff;
}
:root.dark .front-matter-tag { color: #93c5fd; background: #1e293b; }
.front-matter-fields summary {
  cursor: pointer;
  color: #6b7280;
  user-select: none;
}
.front-matter-fields dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.25rem 1rem;
  margin: 0.5rem 0 0;
  padding: 0.75rem 1rem;
  border-radius: 6px;
  border: 1px solid #e5e7eb;
  background: #f9fafb;
}
:root.dark .front-matter-fields dl { border-color: #374151; background: #111827; }
.front-matter-fields dt { color: #6b7280; font-weight: 500; }
.front-matter-fields dd { margin: 0; overflow-wrap: anywhere; }

/* Alerts: GitHub "> [!NOTE]" blocks and Obsidian callouts. They are
   blockquotes (or <details> when foldable), so the quote styling is undone. */
.prose .markdown-alert {
  --alert-color: #2563eb;
  margin: 1.25rem 0;
  padding: 0.6rem 1rem;
  border-left: 4px solid var(--alert-color);
  border-radius: 0 6px 6px 0;
  font-style: normal;
  quotes: none;
}
/* Beats the themed .prose blockquote background and color rules below. */
:root.dark .prose .markdown-alert,
:root:not(.dark) .prose .markdown-alert {
  background: color-mix(in srgb, var(--alert-color) 8%, transparent);
  color: inherit;
}
.prose .markdown-alert p { margin: 0.4rem 0; }
.prose .markdown-alert p:not(.markdown-alert-title)::before,
.prose .markdown-alert p::after { content: none; }
.prose .markdown-alert-tip { --alert-color: #16a34a; }
.prose .markdown-alert-important { --alert-color: #9333ea; }
.prose .markdown-alert-warning { --alert-color: #ca8a04; }
.prose .markdown-alert-caution { --alert-color: #dc2626; }
.prose .markdown-alert-title {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-weight: 600;
  color: var(--alert-color);
}
.prose .markdown-alert-title::before {
  content: '';
  width: 1em;
  height: 1em;
  flex-shrink: 0;
  background: currentColor;
  -webkit-mask: var(--alert-icon) center / contain no-repeat;
  mask: var(--alert-icon) center / contain no-repeat;
}
.prose summary.markdown-alert-title { cursor: pointer; list-style: none; }
.prose summary.markdown-alert-title::-webkit-details-marker { display: none; }
.prose summary.markdown-alert-title::after {
  content: '▸';
  margin-left: auto;
  font-size: 0.8em;
  transition: transform 0.15s ease;
}
.prose details[open] > summary.markdown-alert-title::after { transform: rotate(90deg); }
.prose .markdown-alert-note {
  --alert-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0Zm.75 7h-1.5v5h1.5Zm0-3h-1.5v1.5h1.5Z'/%3E%3C/svg%3E");
}
.prose .markdown-alert-tip {
  --alert-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M8 0a5.5 5.5 0 0 1 3.2 10l-.2.2V12H5v-1.8l-.2-.2A5.5 5.5 0 0 1 8 0ZM5.5 13.5h5V15a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1Z'/%3E%3C/svg%3E");
}
.prose .markdown-alert-important {
  --alert-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M1.5 1h13A1.5 1.5 0 0 1 16 2.5v9a1.5 1.5 0 0 1-1.5 1.5H7l-4 3v-3H1.5A1.5 1.5 0 0 1 0 11.5v-9A1.5 1.5 0 0 1 1.5 1Zm7.25 2h-1.5v4.5h1.5Zm0 6h-1.5v1.5h1.5Z'/%3E%3C/svg%3E");
}
.prose .markdown-alert-warning,
.prose .markdown-alert-caution {
  --alert-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M8 .5 16 15H0Zm.75 5h-1.5v5h1.5Zm0 6.5h-1.5v1.5h1.5Z'/%3E%3C/svg%3E");
}

/* Blockquote */
.prose blockquote {
  border-left: 4px solid #3b82f6;
  border-radius: 0 6px 6px 0;
  padding: 0.75rem 1.25rem;
}
:root.dark .prose blockquote { background: #111827; color: #d1d5db; }
:root:not(.dark) .prose blockquote { background: #eff6ff; color: #1e3a5f; }
.prose blockquote p { margin: 0; }
</style>
