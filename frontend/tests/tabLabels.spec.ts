import { describe, it, expect } from 'vitest'
import { tabLabels } from '../src/utils/tabLabels'

const doc = (filePath: string, sourceId = 's1') => ({ sourceId, filePath })
const names = (id: string) => ({ s1: 'Docs', s2: 'Wiki' })[id]
const hints = (...tabs: Parameters<typeof tabLabels>[0]) => tabLabels(tabs, names).map((label) => label.hint)

describe('tabLabels', () => {
  it('shows the file name alone when it is unique', () => {
    expect(tabLabels([doc('guide/a.md'), doc('b.md')], names)).toEqual([{ name: 'a.md', hint: '' }, { name: 'b.md', hint: '' }])
  })

  it('has no name for an empty tab', () => {
    expect(tabLabels([{ sourceId: null, filePath: null }], names)).toEqual([{ name: null, hint: '' }])
  })

  it('adds the parent folder to equal file names', () => {
    expect(hints(doc('x/README.md'), doc('y/README.md'), doc('README.md'))).toEqual(['x', 'y', '/'])
  })

  it('adds the source name when the parent folder is equal too', () => {
    expect(hints(doc('x/README.md'), doc('x/README.md', 's2'))).toEqual(['Docs', 'Wiki'])
  })

  it('falls back to the whole folder path', () => {
    expect(hints(doc('a/x/README.md'), doc('b/x/README.md'))).toEqual(['a/x', 'b/x'])
  })

  it('does not tell duplicate tabs of one document apart', () => {
    expect(hints(doc('x/README.md'), doc('x/README.md'))).toEqual(['', ''])
  })
})
