import type { ViewerTab } from '../types'

type TabDocument = Pick<ViewerTab, 'sourceId' | 'filePath'>

export interface TabLabel {
  // Null for a tab without a document.
  name: string | null
  // Tells apart different documents that share a file name.
  hint: string
}

function splitPath(filePath: string) {
  const parts = filePath.split('/').filter(Boolean)
  const name = parts.pop() ?? filePath
  return { name, parent: parts[parts.length - 1] ?? '/', folder: parts.join('/') || '/' }
}

export function tabLabels(
  tabs: TabDocument[],
  sourceName: (sourceId: string) => string | undefined,
): TabLabel[] {
  const details = tabs.map((tab) =>
    tab.sourceId && tab.filePath
      ? { path: tab.filePath, source: sourceName(tab.sourceId) ?? tab.sourceId, sourceId: tab.sourceId, ...splitPath(tab.filePath) }
      : null,
  )

  return details.map((own) => {
    if (!own) return { name: null, hint: '' }
    const rivals = details.filter((other) =>
      other && other.name === own.name && (other.path !== own.path || other.sourceId !== own.sourceId))
    if (!rivals.length) return { name: own.name, hint: '' }

    const isUnique = (key: 'parent' | 'source' | 'folder') => rivals.every((other) => other![key] !== own[key])
    if (isUnique('parent')) return { name: own.name, hint: own.parent }
    if (isUnique('source')) return { name: own.name, hint: own.source }
    if (isUnique('folder')) return { name: own.name, hint: own.folder }
    return { name: own.name, hint: `${own.source}/${own.folder}` }
  })
}
