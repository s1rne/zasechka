import './styles.css'
import { app, loadState, render } from './app.ts'
import { h } from './ui/dom.ts'
import './screens/home.ts'
import './screens/key.ts'
import './screens/record.ts'
import './screens/detail.ts'
import './screens/open.ts'
import './screens/check.ts'
import './screens/settings.ts'

async function watchUpdates() {
  if (!('serviceWorker' in navigator) || location.hostname === 'localhost') return
  const reg = await navigator.serviceWorker.register('sw.js')
  const offer = (worker: ServiceWorker) => {
    if (document.querySelector('.update')) return
    const bar = h('div', { class: 'update', role: 'status' },
      h('span', null, app.S.update.text),
      h('button', { class: 'btn', on: { click: () => worker.postMessage('activate') } }, app.S.update.button),
    )
    document.body.append(bar)
  }
  if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting)
  reg.addEventListener('updatefound', () => {
    const w = reg.installing
    w?.addEventListener('statechange', () => {
      if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w)
    })
  })
  // Reload only when a new version replaces an old one, not when the first install
  // takes control, which would throw away a key the person is writing down.
  const hadController = !!navigator.serviceWorker.controller
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return
    reloading = true
    location.reload()
  })
}

async function main() {
  app.root = document.getElementById('app')!
  await loadState()
  navigator.storage?.persist?.().catch(() => {})
  addEventListener('hashchange', render)
  await render()
  watchUpdates().catch(() => {})
}

main()
