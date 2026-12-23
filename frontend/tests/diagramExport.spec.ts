import { describe, it, expect } from 'vitest'
import { diagramFileName, pngScale, toStandaloneSvg } from '../src/utils/diagramExport'

function svgFrom(markup: string): SVGSVGElement {
  const host = document.createElement('div')
  host.innerHTML = markup
  return host.querySelector('svg')!
}

describe('toStandaloneSvg', () => {
  const source = svgFrom(
    '<svg width="100%" style="max-width: 300px;" viewBox="-8 -4 300 120"><text>a->b &amp; c</text></svg>'
  )
  const { xml, width, height } = toStandaloneSvg(source, '#ffffff')
  const svg = new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement

  it('gives the image its own size', () => {
    expect([width, height]).toEqual([300, 120])
    expect(svg.getAttribute('width')).toBe('300')
    expect(xml).not.toContain('max-width: 300px')
  })

  it('is valid XML with a background behind the whole diagram', () => {
    expect(svg.querySelector('parsererror')).toBeNull()
    const rect = svg.firstElementChild!
    expect(['x', 'y', 'width', 'height'].map((name) => rect.getAttribute(name))).toEqual(['-8', '-4', '300', '120'])
    expect(rect.getAttribute('style')).toContain('#ffffff')
    expect(svg.querySelector('text')?.textContent).toBe('a->b & c')
  })

  it('rejects a diagram without a usable size', () => {
    expect(() => toStandaloneSvg(svgFrom('<svg></svg>'), '#fff')).toThrow()
  })
})

describe('pngScale', () => {
  it('doubles the size but stays within what a canvas can hold', () => {
    expect(pngScale(800, 400)).toBe(2)
    expect(pngScale(16384, 400)).toBe(0.5)
  })
})

describe('diagramFileName', () => {
  it('names the file after the document and the diagram order', () => {
    expect(diagramFileName('team/설계 문서.v2.md', 0, 'png')).toBe('설계 문서.v2-diagram-1.png')
    expect(diagramFileName('a.md', 2, 'svg')).toBe('a-diagram-3.svg')
  })
})
