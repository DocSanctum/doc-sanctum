import { clampScale } from '../composables/usePanZoom'

// 'auto' and 'fit' follow the pane width, while a number is a scale the
// reader picked with the zoom buttons.
export type DiagramZoom = 'auto' | 'fit' | number

// Diagram text is 16px at full size, so it stays at about 11px or larger.
export const MIN_AUTO_SCALE = 0.7
const STEP = 1.25

export function diagramScale(zoom: DiagramZoom, diagramWidth: number, availableWidth: number): number {
  if (typeof zoom === 'number') return zoom
  if (diagramWidth <= 0 || availableWidth <= 0) return 1
  const fit = Math.min(1, availableWidth / diagramWidth)
  return zoom === 'fit' ? fit : Math.max(MIN_AUTO_SCALE, fit)
}

// Maps a toolbar action to the next zoom, or null for an unknown action.
export function nextDiagramZoom(action: string | undefined, scale: number): DiagramZoom | null {
  switch (action) {
    case 'in': return clampScale(scale * STEP)
    case 'out': return clampScale(scale / STEP)
    case 'reset': return 1
    case 'fit': return 'fit'
    default: return null
  }
}
