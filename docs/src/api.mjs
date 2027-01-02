import api from './generated/api.json'

// Names of the main module come with a prefix once the package has another module.
const items = [...api.types, ...api.functions].map(item => ({ ...item, name: (item.qualifiedName || item.name).replace(/^lib\./, '') }))
export const names = items.map(item => item.name)

export function find(name) {
  const item = items.find(item => item.name === name)
  if (!item) throw new Error('Unknown API: ' + name)
  return item.signature
}
