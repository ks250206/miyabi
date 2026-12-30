import { signal, derived } from './generated/host/state.mjs'
import { hydrate } from './generated/host/dom.mjs'
import { pad } from './pad.js'

const calm = matchMedia('(prefers-reduced-motion: reduce)')

// Count what the browser reports, so that the page shows Miyabi's actual DOM work.
function summarize(records) {
  const added = new Set(), removed = new Set(), texts = new Set()
  let attributes = 0
  for (const record of records) {
    for (const node of record.addedNodes) added.add(node)
    for (const node of record.removedNodes) removed.add(node)
    if (record.type === 'characterData') texts.add(record.target)
    if (record.type === 'attributes') attributes++
  }
  const moved = [...added].filter(node => removed.has(node))
  const created = [...added].filter(node => !removed.has(node))
  const counts = [['追加', created.length], ['移動', moved.length], ['削除', removed.size - moved.length], ['文字', texts.size], ['属性', attributes]]
  const changed = new Set([...added, ...[...texts].map(node => node.parentElement)].filter(node => node.isConnected && node.animate))
  if (!calm.matches) {
    for (const node of changed) node.animate([{ outline: '3px solid #df9465' }, { outline: '3px solid transparent' }], 900)
  }
  return counts.filter(([, n]) => n).map(([name, n]) => name + ' ' + n).join('、') || 'なし'
}

async function start(root) {
  const demos = await import('./generated/demos.mjs')
  const name = root.dataset.demo
  const log = root.parentElement.querySelector('.demo-log')
  const model = signal(demos[name + '_initial']())
  const changes = new MutationObserver(() => {})
  hydrate(root, derived([model], demos[name + '_view']), (action, value, key) => {
    model.set(demos[name + '_update'](model.get(), action, value, key))
    // Rendering finishes after this callback returns.
    queueMicrotask(() => {
      log.textContent = `操作 ${action} / 値 ${JSON.stringify(value)}${key && ` / キー ${key}`} → 変更した DOM：${summarize(changes.takeRecords())}`
    })
  }, { pad })
  changes.observe(root, { subtree: true, childList: true, characterData: true, attributes: true })
  root.dataset.ready = ''
}

const near = new IntersectionObserver(entries => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue
    near.unobserve(target)
    start(target)
  }
}, { rootMargin: '600px' })
for (const root of document.querySelectorAll('[data-demo]')) near.observe(root)
