import { mermaidConfig } from './mermaidTheme'
import { drawDiagram } from './mermaidRenderer'

export type DiagramFormat = 'png' | 'svg'

const SVG_NS = 'http://www.w3.org/2000/svg'
// Browsers fail to draw canvases much larger than this on either side.
const MAX_PNG_SIDE = 8192
// Gantt charts take the width of the element they are drawn in.
const DRAWING_WIDTH = 1200

function addSvg(parent: Element, name: string, attributes: Record<string, string | number>, text = '') {
  const el = document.createElementNS(SVG_NS, name)
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, String(value))
  el.textContent = text
  parent.append(el)
}

// Splits a laid out text node into the pieces that share a line on screen.
function textLines(node: Text): { text: string; box: DOMRect }[] {
  const lines: { start: number; end: number; top: number }[] = []
  const range = document.createRange()
  for (let i = 0; i < node.data.length; i++) {
    range.setStart(node, i)
    range.setEnd(node, i + 1)
    const box = range.getBoundingClientRect()
    if (!box.width || !node.data[i].trim()) continue
    const line = lines[lines.length - 1]
    if (line && Math.abs(line.top - box.top) < box.height / 2) line.end = i + 1
    else lines.push({ start: i, end: i + 1, top: box.top })
  }
  return lines.map(({ start, end }) => {
    range.setStart(node, start)
    range.setEnd(node, end)
    return { text: node.data.slice(start, end), box: range.getBoundingClientRect() }
  })
}

// Mermaid writes labels as HTML, which most image editors cannot show. Each
// one is redrawn as SVG text where the browser placed it on the page.
function flattenHtmlLabels(svg: SVGSVGElement) {
  const labels = svg.querySelectorAll('foreignObject')
  if (labels.length === 0) return
  const measure = document.createElement('canvas').getContext('2d')
  labels.forEach((label) => {
    const parent = label.parentElement as unknown as SVGGraphicsElement
    const toLocal = parent.getScreenCTM()?.inverse()
    if (!toLocal || !measure) return
    const group = document.createElementNS(SVG_NS, 'g')
    const walker = document.createTreeWalker(label, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode
      if (node instanceof Element) {
        const fill = getComputedStyle(node).backgroundColor
        const box = node.getBoundingClientRect()
        if (fill === 'rgba(0, 0, 0, 0)' || !box.width) continue
        const { x, y } = new DOMPoint(box.left, box.top).matrixTransform(toLocal)
        addSvg(group, 'rect', { x, y, width: box.width, height: box.height, style: `fill:${fill};stroke:none` })
        continue
      }
      const css = getComputedStyle(node.parentElement as Element)
      const font = `font-style:${css.fontStyle};font-weight:${css.fontWeight};font-size:${css.fontSize};font-family:${css.fontFamily}`
      measure.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`
      const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = measure.measureText('x')
      for (const { text, box } of textLines(node as Text)) {
        const baseline = box.top + (box.height * ascent) / (ascent + descent)
        const { x, y } = new DOMPoint(box.left + box.width / 2, baseline).matrixTransform(toLocal)
        // Centered, so a substituted font stays in the middle of its box.
        addSvg(group, 'text', { x, y, style: `text-anchor:middle;dominant-baseline:auto;fill:${css.color};stroke:none;${font}` }, text)
      }
    }
    // A <switch> holds a plain copy of the same label as a fallback.
    if (parent.tagName === 'switch') parent.replaceWith(group)
    else label.replaceWith(group)
  })
}

// Turns a diagram that is on the page into a standalone image with a fixed
// size, a solid background and no HTML.
export function toStandaloneSvg(svg: SVGSVGElement, background: string) {
  const [x, y, width, height] = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number)
  if (!(width > 0) || !(height > 0)) throw new Error('The diagram has no size.')
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  svg.style.maxWidth = 'none'
  flattenHtmlLabels(svg)
  addSvg(svg, 'rect', { x, y, width, height, style: `fill:${background};stroke:none` })
  svg.prepend(svg.lastElementChild as Element)
  return { xml: new XMLSerializer().serializeToString(svg), width, height }
}

export function pngScale(width: number, height: number): number {
  return Math.min(2, MAX_PNG_SIDE / Math.max(width, height))
}

async function toPng(xml: string, width: number, height: number): Promise<Blob> {
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`
  await image.decode()
  const scale = pngScale(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * scale)
  canvas.height = Math.ceil(height * scale)
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The PNG could not be made.'))), 'image/png')
  })
}

// Always drawn in the light colors, because saved diagrams usually end up
// in documents with a white page.
export async function exportDiagram(source: string, format: DiagramFormat): Promise<Blob> {
  const { fontFamily } = getComputedStyle(document.body)
  let background = '#ffffff'
  const host = document.createElement('div')
  host.style.cssText = `position:fixed;left:-99999px;top:0;width:${DRAWING_WIDTH}px;visibility:hidden`
  document.body.append(host)
  try {
    const markup = await drawDiagram(
      source,
      (ownTheme) => {
        if (ownTheme?.includes('dark')) background = '#161b22'
        const config = mermaidConfig(false, fontFamily, Boolean(ownTheme))
        if (config.themeVariables) {
          config.themeVariables = { ...config.themeVariables, background, edgeLabelBackground: background }
        }
        return config
      },
      async (mermaid) => (await mermaid.render(`diagram-export-${Date.now()}`, source, host)).svg
    )
    host.innerHTML = markup
    const svg = host.querySelector('svg')
    if (!svg) throw new Error('The diagram was not drawn.')
    const { xml, width, height } = toStandaloneSvg(svg, background)
    return format === 'png' ? await toPng(xml, width, height) : new Blob([xml], { type: 'image/svg+xml' })
  } finally {
    host.remove()
  }
}

export function diagramFileName(documentPath: string, index: number, format: DiagramFormat): string {
  const name = (documentPath.split('/').pop() ?? '').replace(/\.[^.]+$/, '') || 'document'
  return `${name}-diagram-${index + 1}.${format}`
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  // Some browsers read the URL only after the click has been handled.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
