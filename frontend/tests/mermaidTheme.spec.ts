import { describe, it, expect } from 'vitest'
import { mermaidConfig } from '../src/utils/mermaidTheme'

describe('mermaidConfig', () => {
  it('uses the app colors and font for each mode', () => {
    const light = mermaidConfig(false, 'system-ui', false)
    const dark = mermaidConfig(true, 'system-ui', false)
    expect(light.theme).toBe('base')
    expect(light.themeVariables.fontFamily).toBe('system-ui')
    expect(light.themeVariables.primaryColor).not.toBe(dark.themeVariables.primaryColor)
  })

  it('leaves a diagram that names its own theme alone', () => {
    expect(mermaidConfig(true, 'system-ui', true)).not.toHaveProperty('themeVariables')
    expect(mermaidConfig(false, 'system-ui', true).theme).toBe('default')
  })

  it('always renders in strict mode', () => {
    expect(mermaidConfig(false, 'x', false).securityLevel).toBe('strict')
    expect(mermaidConfig(false, 'x', true).securityLevel).toBe('strict')
  })
})
