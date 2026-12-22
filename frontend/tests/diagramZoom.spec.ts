import { describe, it, expect } from 'vitest'
import { MIN_AUTO_SCALE, diagramScale, nextDiagramZoom } from '../src/utils/diagramZoom'

describe('diagramScale', () => {
  it('keeps a diagram that already fits at full size', () => {
    expect(diagramScale('auto', 400, 800)).toBe(1)
    expect(diagramScale('fit', 400, 800)).toBe(1)
  })

  it('shrinks a slightly wide diagram to the available width', () => {
    expect(diagramScale('auto', 1000, 800)).toBe(0.8)
  })

  it('stops shrinking automatically at the readable minimum', () => {
    expect(diagramScale('auto', 4000, 800)).toBe(MIN_AUTO_SCALE)
    expect(diagramScale('fit', 4000, 800)).toBe(0.2)
  })

  it('uses full size while the width is unknown', () => {
    expect(diagramScale('auto', 1000, 0)).toBe(1)
  })

  it('ignores the available width once a scale was picked', () => {
    expect(diagramScale(1.5, 1000, 200)).toBe(1.5)
  })
})

describe('nextDiagramZoom', () => {
  it('steps from the scale on screen', () => {
    expect(nextDiagramZoom('in', 0.8)).toBeCloseTo(1)
    expect(nextDiagramZoom('out', 1)).toBeCloseTo(0.8)
  })

  it('returns to full size or fits the width', () => {
    expect(nextDiagramZoom('reset', 0.7)).toBe(1)
    expect(nextDiagramZoom('fit', 0.7)).toBe('fit')
  })

  it('ignores unknown actions', () => {
    expect(nextDiagramZoom(undefined, 1)).toBeNull()
  })
})
