import { h, icon } from '../ui/dom.ts'
import { app, formatDate, formatHeight, onLeave, page, route } from '../app.ts'
import { artVerify } from '../ui/art.ts'
import { readZip } from '../core/zip.ts'
import { verifyRecording, type Verdict } from '../core/verify.ts'
import type { RecordHeader } from '../core/container.ts'

interface Inputs {
  video?: { name: string; data: Uint8Array }
  ots?: Uint8Array
  header: RecordHeader | null
}

const isVideo = (n: string) => /\.(mp4|webm|mov|m4v)$/i.test(n)

async function collect(files: File[]): Promise<Inputs> {
  const named: { name: string; data: Uint8Array }[] = []
  for (const f of files) {
    const data = new Uint8Array(await f.arrayBuffer())
    if (/\.zip$/i.test(f.name)) named.push(...(await readZip(data)).map((e) => ({ name: e.name.split('/').pop()!, data: e.data })))
    else named.push({ name: f.name, data })
  }
  const video = named.find((n) => isVideo(n.name))
  const ots = named.find((n) => /\.ots$/i.test(n.name))
  const json = named.find((n) => /\.json$/i.test(n.name))
  let header: RecordHeader | null = null
  if (json) {
    try {
      const info = JSON.parse(new TextDecoder().decode(json.data))
      header = { format: 'zasechka/1', created: info.created, mime: '', block: info.block ?? null, words: info.words ?? [] }
    } catch {
      header = null
    }
  }
  return { video, ots: ots?.data, header }
}

function verdictView(v: Verdict, video: { name: string; data: Uint8Array }, urls: string[]): HTMLElement {
  const S = app.S
  const C = S.check
  const items: HTMLElement[] = []
  const item = (state: 'ok' | 'bad' | 'wait' | 'ask', text: string, extra?: Node) =>
    items.push(h('li', { class: state }, icon(state === 'ok' ? 'check' : state === 'bad' ? 'cross' : state === 'ask' ? 'eye' : 'clock', 20), h('div', null, h('p', null, text), extra)))

  let title: string
  let tone: 'ok' | 'bad' | 'wait'
  let lead = ''
  if (!v.hashMatches) {
    title = C.changedTitle
    tone = 'bad'
    lead = C.changedText
  } else if (v.upper.state === 'pending') {
    title = C.pendingTitle
    tone = 'wait'
    lead = C.pendingText
  } else if (v.upper.state === 'mismatch') {
    title = C.mismatchTitle
    tone = 'bad'
    lead = C.mismatchText
  } else if (v.upper.state === 'offline') {
    title = C.offlineTitle
    tone = 'wait'
    lead = C.offlineText
  } else {
    const upper = formatDate(v.upper.bound.time, true)
    title = v.lower.state === 'ok' ? C.between(formatDate(v.lower.bound.time, true), upper) : C.notAfterOnly(upper)
    tone = 'ok'
  }

  item(v.hashMatches ? 'ok' : 'bad', v.hashMatches ? C.hashOk : C.changedText)
  if (v.upper.state === 'confirmed') item('ok', C.upperOk(formatHeight(v.upper.bound.height), formatDate(v.upper.bound.time, true), v.upper.bound.sources))
  if (v.lower.state === 'ok') {
    item('ok', C.lowerOk(formatHeight(v.lower.bound.height), formatDate(v.lower.bound.time, true)))
    item('ask', C.lowerAsk, h('p', { class: 'codewords-list' }, ...v.lower.words.map((w) => h('span', null, w))))
  } else if (v.lower.state === 'mismatch') {
    item('bad', C.lowerBad)
  } else if (v.lower.state === 'none') {
    item('wait', C.lowerNone)
  } else if (v.lower.state === 'offline') {
    item('wait', C.offlineText)
  }

  const url = URL.createObjectURL(new Blob([video.data as BlobPart]))
  urls.push(url)
  return h('section', { class: `verdict ${tone}` },
    h('h2', { class: 'verdict-title' }, title),
    lead && h('p', null, lead),
    h('ul', { class: 'checks' }, ...items),
    h('video', { src: url, controls: true, playsinline: true, preload: 'metadata', class: 'player' }),
    h('p', { class: 'muted' }, C.limits),
    h('details', { class: 'tech' },
      h('summary', null, C.tech),
      h('dl', { class: 'facts' },
        h('dt', null, C.digest), h('dd', { class: 'mono' }, v.digest),
        h('dt', null, 'OpenTimestamps'), h('dd', null, v.upper.state === 'confirmed' ? S.block(formatHeight(v.upper.bound.height)) : title),
      ),
    ),
  )
}

route(/^\/check$/, () => {
  const S = app.S
  const urls: string[] = []
  onLeave(() => urls.forEach((u) => URL.revokeObjectURL(u)))
  const out = h('div', { class: 'results', 'aria-live': 'polite' })
  const picker = h('input', { type: 'file', multiple: true, class: 'file-input', id: 'check-files' }) as HTMLInputElement
  const pick = h('label', { class: 'btn primary file', for: 'check-files' }, S.check.pick)
  picker.addEventListener('change', async () => {
    const files = [...(picker.files ?? [])]
    picker.value = ''
    if (!files.length) return
    out.replaceChildren(h('p', { class: 'muted' }, S.check.running))
    try {
      const inp = await collect(files)
      if (!inp.video) return out.replaceChildren(h('p', { class: 'error' }, S.check.needVideo))
      if (!inp.ots) return out.replaceChildren(h('p', { class: 'error' }, S.check.needOts))
      let verdict: Verdict
      try {
        verdict = await verifyRecording(inp.video.data, inp.ots, inp.header)
      } catch {
        return out.replaceChildren(h('p', { class: 'error' }, S.check.badOts))
      }
      out.replaceChildren(verdictView(verdict, inp.video, urls))
      pick.textContent = S.check.again
      pick.classList.remove('primary')
    } catch {
      out.replaceChildren(h('p', { class: 'error' }, S.check.badOts))
    }
  })
  return page({ title: S.check.title, back: '/' },
    h('div', { class: 'slide-art small' }, artVerify(S.check.title)),
    h('p', { class: 'lead' }, S.check.text),
    h('div', { class: 'field' }, pick, picker),
    out,
  )
})
