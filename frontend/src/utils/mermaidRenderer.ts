import type { Mermaid, MermaidConfig } from 'mermaid'

// Loaded on first use, since mermaid is large and most documents have no
// diagrams.
let loading: Promise<Mermaid> | null = null
let queue: Promise<unknown> = Promise.resolve()

function loadMermaid(): Promise<Mermaid> {
  loading ??= import('mermaid').then((module) => module.default)
  // A failed download is forgotten, so the next diagram tries again.
  loading.catch(() => { loading = null })
  return loading
}

// Mermaid has one global config, so each draw waits for the previous one.
// The config builder receives the theme the diagram names itself, if any.
export function drawDiagram<T>(
  source: string,
  config: (ownTheme: string | undefined) => MermaidConfig,
  draw: (mermaid: Mermaid) => Promise<T>
): Promise<T> {
  const result = queue.then(async () => {
    const mermaid = await loadMermaid()
    const parsed = await mermaid.parse(source, { suppressErrors: true })
    mermaid.initialize(config(parsed ? parsed.config.theme : undefined))
    return draw(mermaid)
  })
  queue = result.catch(() => {})
  return result
}
