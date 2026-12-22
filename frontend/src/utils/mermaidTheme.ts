import type { MermaidConfig } from 'mermaid'
import palettes from '../data/mermaidTheme.json'

// Page colors behind a diagram, so edge labels blend into the block.
const BACKGROUND = { light: '#f9fafb', dark: '#161b22' }

// Mermaid lays these colors over any theme a diagram names itself, so such
// a diagram gets a plain config that leaves its own theme intact.
export function mermaidConfig(dark: boolean, fontFamily: string, hasOwnTheme: boolean): MermaidConfig {
  const base: MermaidConfig = { startOnLoad: false, securityLevel: 'strict' }
  if (hasOwnTheme) return { ...base, theme: dark ? 'dark' : 'default' }
  const mode = dark ? 'dark' : 'light'
  const background = BACKGROUND[mode]
  return {
    ...base,
    theme: 'base',
    fontFamily,
    themeVariables: { ...palettes[mode], fontFamily, background, edgeLabelBackground: background },
  }
}
