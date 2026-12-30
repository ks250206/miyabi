import api from './generated/api.json'

const items = [...api.types, ...api.functions]
export const names = items.map(item => item.name)

export function find(name) {
  const item = items.find(item => item.name === name)
  if (!item) throw new Error('Unknown API: ' + name)
  return item.signature
}
