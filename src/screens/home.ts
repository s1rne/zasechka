import { h, icon } from '../ui/dom.ts'
import { notch } from '../ui/stamp.ts'
import { artChain, artEmpty, artPrivate, artRecord, artVerify } from '../ui/art.ts'
import { app, download, fileBase, formatDate, formatDuration, isIos, isStandalone, onLeave, render, route, setLang } from '../app.ts'
import { getSetting, listRecords, setSetting, updateRecord, type RecordEntry } from '../store.ts'
import { proofsFile, refreshProofs } from '../proofs.ts'

let installEvent: (Event & { prompt: () => Promise<void> }) | null = null
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installEvent = e as typeof installEvent
})

const ART = [artRecord, artChain, artVerify, artPrivate]

function welcome() {
  const S = app.S
  const I = S.intro
  let at = 0
  const stage = h('div', { class: 'slide', 'aria-live': 'polite' })
  const dots = h('div', { class: 'dots', 'aria-hidden': 'true' }, ...I.slides.map(() => h('span')))
  const next = h('button', { class: 'btn primary big' })
  const skip = h('a', { class: 'btn quiet', href: '#/key' }, I.skip)
  const draw = () => {
    const slide = I.slides[at]
    const parts: Node[] = [
      h('div', { class: 'slide-art' }, ART[at](slide.title)),
      h('p', { class: 'muted small' }, I.step(at + 1, I.slides.length)),
      h('h2', { class: 'slide-title' }, slide.title),
      h('p', { class: 'slide-text' }, slide.text),
    ]
    if (at === 0) parts.push(h('div', { class: 'chips', 'aria-label': I.usesTitle }, ...I.uses.map((u) => h('span', null, u))))
    stage.replaceChildren(...parts)
    stage.classList.remove('enter')
    void stage.offsetWidth
    stage.classList.add('enter')
    ;[...dots.children].forEach((d, i) => d.classList.toggle('on', i === at))
    const last = at === I.slides.length - 1
    next.textContent = last ? I.start : I.next
    skip.hidden = last
  }
  const go = (d: number) => {
    const to = at + d
    if (to < 0) return
    if (to >= I.slides.length) return void (location.hash = '/key')
    at = to
    draw()
  }
  next.addEventListener('click', () => go(1))
  let x0 = 0
  stage.addEventListener('touchstart', (e) => (x0 = e.touches[0].clientX), { passive: true })
  stage.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - x0
    if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1)
  })
  draw()
  return h('div', { class: 'page welcome' },
    h('header', { class: 'brand' }, notch(30), h('h1', null, S.name),
      h('button', { class: 'lang', on: { click: async () => { await setLang(S.lang === 'ru' ? 'en' : 'ru'); render() } } }, I.otherLang),
    ),
    stage,
    h('div', { class: 'welcome-actions' },
      dots,
      next,
      skip,
    ),
    h('nav', { class: 'welcome-links' },
      h('a', { href: '#/check' }, I.check),
      h('a', { href: '#/about' }, I.about),
    ),
  )
}

export function statusLine(r: RecordEntry): HTMLElement {
  const S = app.S
  if (r.confirmed) return h('span', { class: 'status ok' }, icon('check', 18), S.status.confirmed(formatDate(r.confirmed.time)))
  if (!r.ots) return h('span', { class: 'status bad' }, icon('warn', 18), S.status.unstamped)
  return h('span', { class: 'status wait' }, icon('clock', 18), S.status.pending)
}

function row(r: RecordEntry) {
  const S = app.S
  return h('li', null,
    h('a', { class: 'record', href: `#/r/${r.id}` },
      h('span', { class: 'record-date' }, formatDate(Date.parse(r.created))),
      h('span', { class: 'record-meta' }, formatDuration(r.durationMs)),
      statusLine(r),
      !r.saved && r.localCopy && h('span', { class: 'status bad' }, icon('warn', 18), S.status.unsaved),
    ),
  )
}

async function installBanner(): Promise<HTMLElement | null> {
  const S = app.S
  if (isStandalone() || (await getSetting('installDismissed'))) return null
  if (!installEvent && !isIos()) return null
  const box = h('div', { class: 'banner' }, h('p', null, S.home.install))
  const dismiss = h('button', { class: 'btn quiet', on: { click: async () => { await setSetting('installDismissed', true); box.remove() } } }, S.home.installLater)
  if (installEvent) {
    const ev = installEvent
    box.append(h('div', { class: 'row' },
      h('button', { class: 'btn', on: { click: async () => { await ev.prompt(); installEvent = null; box.remove() } } }, S.home.installButton),
      dismiss,
    ))
  } else {
    box.append(h('p', { class: 'muted' }, S.home.installIos), h('div', { class: 'row' }, dismiss))
  }
  return box
}

function proofsBanner(records: RecordEntry[]): HTMLElement | null {
  const S = app.S
  const fresh = records.filter((r) => r.confirmed && !r.proofsExported)
  if (!fresh.length || !app.lock) return null
  const lock = app.lock
  return h('div', { class: 'banner' },
    h('p', null, S.home.proofs),
    h('div', { class: 'row' }, h('button', {
      class: 'btn',
      on: {
        click: async () => {
          download(`${fileBase(new Date().toISOString())}-proofs.age`, proofsFile(records, lock) as BlobPart[])
          for (const r of fresh) await updateRecord(r.id, { proofsExported: true })
          render()
        },
      },
    }, icon('download', 20), S.home.proofsButton)),
  )
}

route(/^\/$/, async () => {
  const S = app.S
  if (!app.lock) return welcome()
  const records = await listRecords()
  if (records.some((r) => !r.confirmed)) {
    const tick = () => refreshProofs().then((changed) => {
      if (changed && ['', '#/'].includes(location.hash)) render()
    })
    tick()
    const timer = setInterval(tick, 5 * 60 * 1000)
    onLeave(() => clearInterval(timer))
  }
  return h('div', { class: 'page home' },
    h('header', { class: 'bar' },
      h('div', { class: 'brand small' }, notch(28), h('h1', null, S.name)),
      h('a', { class: 'bar-icon', href: '#/settings', 'aria-label': S.home.settings }, icon('gear')),
    ),
    await installBanner(),
    proofsBanner(records),
    records.length
      ? h('section', null, h('h2', { class: 'list-title' }, S.home.listTitle), h('ul', { class: 'records' }, ...records.map(row)))
      : h('div', { class: 'empty' }, artEmpty(S.home.empty), h('p', null, S.home.empty)),
    h('nav', { class: 'links' },
      h('a', { href: '#/open' }, S.home.open),
      h('a', { href: '#/check' }, S.home.check),
      h('a', { href: '#/about' }, S.home.about),
    ),
    h('div', { class: 'actions sticky' }, h('a', { class: 'btn primary big', href: '#/record' }, S.home.record)),
  )
})
