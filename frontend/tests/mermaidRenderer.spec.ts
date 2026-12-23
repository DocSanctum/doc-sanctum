import { describe, it, expect, vi } from 'vitest'
import { drawDiagram } from '../src/utils/mermaidRenderer'

const log: string[] = []
vi.mock('mermaid', () => ({
  default: {
    parse: async (source: string) => (source === 'bad' ? false : { config: { theme: source } }),
    initialize: (config: { theme?: string }) => log.push(`config ${config.theme}`),
  },
}))

describe('drawDiagram', () => {
  it('finishes one diagram before configuring the next, even after a failure', async () => {
    const draw = (name: string, fail = false) =>
      drawDiagram(name, (theme) => ({ theme: theme as 'dark' }), async () => {
        await new Promise((resolve) => setTimeout(resolve, 5))
        log.push(`drew ${name}`)
        if (fail) throw new Error(name)
        return name
      })
    const results = await Promise.allSettled([draw('one', true), draw('bad'), draw('two')])
    expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled', 'fulfilled'])
    expect(log).toEqual(['config one', 'drew one', 'config undefined', 'drew bad', 'config two', 'drew two'])
  })
})
