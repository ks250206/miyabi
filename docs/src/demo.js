import { start } from './generated/host/app.mjs'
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

// Stands in for storage on a server.
const store = async () => new Date().toLocaleTimeString('ja-JP')

async function run(root) {
  const demos = await import('./generated/demos.mjs')
  const name = root.dataset.demo
  const log = root.parentElement.querySelector('.demo-log')
  const changes = new MutationObserver(() => {})
  const pair = root.dataset.commands === 'true' ? result => result : model => [model, []]
  start(root, {
    initial: () => pair(demos[name + '_initial']()),
    view: demos[name + '_view'],
    update(model, action, value, key) {
      // Rendering finishes after this callback returns.
      queueMicrotask(() => {
        const shown = value.length > 40 ? value.slice(0, 40).replace(/\s+/g, ' ') + '…' : value
        log.textContent = `操作 ${action} / 値 ${JSON.stringify(shown)}${key && ` / キー ${key}`} → 変更した DOM：${summarize(changes.takeRecords())}`
      })
      return pair(demos[name + '_update'](model, action, value, key))
    },
  }, { mount: hydrate, plugins: { pad }, ports: { store } })
  changes.observe(root, { subtree: true, childList: true, characterData: true, attributes: true })
  root.dataset.ready = ''
}

const near = new IntersectionObserver(entries => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue
    near.unobserve(target)
    run(target)
  }
}, { rootMargin: '600px' })
for (const root of document.querySelectorAll('[data-demo]')) near.observe(root)
