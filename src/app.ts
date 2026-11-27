import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { h, clear, icon } from './ui/dom.ts'
import { ru, type Strings } from './ui/strings.ts'
import { en } from './ui/strings-en.ts'
import { getSetting, setSetting } from './store.ts'

const LANGS: Record<string, Strings> = { ru, en }

export const app = {
  S: ru as Strings,
  lock: null as Uint8Array | null,
  root: null as unknown as HTMLElement,
  cleanup: [] as (() => void)[],
}

export async function loadState() {
  const saved = await getSetting<string>('lang')
  app.S = LANGS[saved ?? 'ru'] ?? ru
  document.documentElement.lang = app.S.lang
  app.lock = (await getSetting<Uint8Array>('lock')) ?? null
}

export async function setLang(lang: string) {
  await setSetting('lang', lang)
  app.S = LANGS[lang] ?? ru
  document.documentElement.lang = app.S.lang
}

export function go(path: string) {
  if (location.hash === '#' + path) render()
  else location.hash = path
}

type Screen = (params: string[]) => Node | Promise<Node>
const routes: [RegExp, Screen][] = []

export function route(pattern: RegExp, screen: Screen) {
  routes.push([pattern, screen])
}

let renderId = 0

export async function render() {
  const id = ++renderId
  app.cleanup.splice(0).forEach((fn) => fn())
  const path = location.hash.slice(1) || '/'
  for (const [re, screen] of routes) {
    const m = path.match(re)
    if (!m) continue
    const node = await screen(m.slice(1))
    if (id !== renderId) return
    clear(app.root)
    app.root.append(node)
    window.scrollTo(0, 0)
    const focus = app.root.querySelector<HTMLElement>('h1')
    focus?.setAttribute('tabindex', '-1')
    focus?.focus({ preventScroll: true })
    return
  }
  go('/')
}

export function onLeave(fn: () => void) {
  app.cleanup.push(fn)
}

export function page(opts: { title: string; back?: string | null; className?: string }, ...body: (Node | false | null | undefined)[]): HTMLElement {
  const S = app.S
  return h('div', { class: `page ${opts.className ?? ''}` },
    h('header', { class: 'bar' },
      opts.back !== null && h('a', { class: 'bar-back', href: '#' + (opts.back ?? '/'), 'aria-label': S.back }, icon('back')),
      h('h1', null, opts.title),
    ),
    ...body,
  )
}

export function fingerprint(lock: Uint8Array): string {
  const hex = bytesToHex(sha256(lock)).slice(0, 8).toUpperCase()
  return `${hex.slice(0, 4)}-${hex.slice(4)}`
}

export function formatDate(ms: number, withZone = false): string {
  const S = app.S
  const d = new Date(ms)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  let out = S.lang === 'ru'
    ? `${d.getDate()} ${S.months[d.getMonth()]} ${d.getFullYear()}, ${hm}`
    : `${S.months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}, ${hm}`
  if (withZone) {
    const off = -d.getTimezoneOffset()
    const sign = off >= 0 ? '+' : '−'
    const abs = Math.abs(off)
    out += ` (UTC${sign}${Math.floor(abs / 60)}${abs % 60 ? ':' + String(abs % 60).padStart(2, '0') : ''})`
  }
  return out
}

export function formatDuration(ms: number): string {
  const S = app.S
  const s = Math.round(ms / 1000)
  const m = Math.floor(s / 60)
  return m ? `${m} ${S.min} ${s % 60} ${S.sec}` : `${s} ${S.sec}`
}

export function formatClock(ms: number): string {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function formatSize(bytes: number): string {
  const S = app.S
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} ${S.kb}`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', S.lang === 'ru' ? ',' : '.')} ${S.mb}`
}

export function formatHeight(n: number): string {
  return n.toLocaleString(app.S.lang === 'ru' ? 'ru-RU' : 'en-US')
}

export function fileBase(created: string): string {
  const d = new Date(created)
  const p = (n: number) => String(n).padStart(2, '0')
  return `zasechka-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

export function extFor(mime: string): string {
  return mime.includes('mp4') ? 'mp4' : 'webm'
}

// Saves a file through the browser's download, which on phones lands in Downloads
// (Android) or Files (iPhone).
export function download(name: string, parts: BlobPart[], type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob(parts, { type }))
  const a = h('a', { href: url, download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function canShareFiles(): boolean {
  try {
    return !!navigator.canShare?.({ files: [new File([new Uint8Array(1)], 'x.age', { type: 'application/octet-stream' })] })
  } catch {
    return false
  }
}

export async function shareFile(name: string, parts: BlobPart[]): Promise<boolean> {
  try {
    await navigator.share({ files: [new File(parts, name, { type: 'application/octet-stream' })] })
    return true
  } catch {
    return false
  }
}

// An inline confirmation that replaces the button row until answered.
export function confirmInline(host: HTMLElement, text: string, yes: string, no: string, danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    const prev = [...host.childNodes]
    clear(host)
    const finish = (v: boolean) => {
      clear(host)
      host.append(...prev)
      resolve(v)
    }
    const yesBtn = h('button', { class: danger ? 'btn danger' : 'btn primary', on: { click: () => finish(true) } }, yes)
    host.append(
      h('div', { class: 'confirm', role: 'alertdialog', 'aria-label': text },
        h('p', null, text),
        h('div', { class: 'row' }, yesBtn, h('button', { class: 'btn', on: { click: () => finish(false) } }, no)),
      ),
    )
    yesBtn.focus()
  })
}

export function isIos(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function isStandalone(): boolean {
  return matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true
}

// The three first-run steps, shown on top of each of them.
export function progress(current: number): HTMLElement {
  return h('ol', { class: 'progress', 'aria-label': app.S.steps.join(', ') },
    ...app.S.steps.map((label, i) => h('li', { class: i < current ? 'done' : i === current ? 'now' : '', 'aria-current': i === current ? 'step' : null }, label)),
  )
}
