import { h, icon } from '../ui/dom.ts'
import { stampMark } from '../ui/stamp.ts'
import { artPlaces } from '../ui/art.ts'
import { app, canShareFiles, confirmInline, download, fileBase, formatDate, formatDuration, formatHeight, formatSize, go, page, route, shareFile } from '../app.ts'
import { deleteRecord, getPieces, getRecord, updateRecord, deletePieces, type RecordEntry } from '../store.ts'
import { statusLine } from './home.ts'

export function stampTexts(r: Pick<RecordEntry, 'created' | 'confirmed'>): { top: string; bottom: string; center: string } {
  const S = app.S
  const d = new Date(r.created)
  const top = S.lang === 'ru' ? `${d.getDate()} ${S.months[d.getMonth()]} ${d.getFullYear()}` : `${S.months[d.getMonth()]} ${d.getDate()} ${d.getFullYear()}`
  const center = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const bottom = r.confirmed
    ? S.block(formatHeight(r.confirmed.height))
    : S.status.pending
  return { top: top.toUpperCase(), bottom: bottom.toUpperCase(), center }
}

export function fileName(r: RecordEntry): string {
  return `${fileBase(r.created)}.age`
}

route(/^\/r\/([\w-]+)$/, async ([id]) => {
  const S = app.S
  const r = await getRecord(id)
  if (!r) {
    go('/')
    return h('div')
  }
  const facts: [string, string | Node][] = [
    [S.detail.created, formatDate(Date.parse(r.created), true)],
    [S.detail.duration, formatDuration(r.durationMs)],
    [S.detail.size, formatSize(r.fileSize)],
    [S.detail.notBefore, r.block ? `${formatDate(r.block.time)}, ${S.block(formatHeight(r.block.height))}` : S.detail.noWords],
    [S.detail.notAfter, r.confirmed ? `${formatDate(r.confirmed.time)}, ${S.block(formatHeight(r.confirmed.height))}` : S.detail.waiting],
  ]
  if (r.words.length) facts.push([S.detail.words, r.words.join(', ')])
  facts.push([S.detail.file, fileName(r)])

  const actions = h('div', { class: 'actions' },
    r.localCopy && h('a', { class: 'btn primary', href: `#/r/${r.id}/save` }, icon('download', 20), S.detail.save),
    h('button', {
      class: 'btn quiet',
      on: {
        click: async () => {
          if (await confirmInline(actions, S.detail.removeConfirm, S.detail.removeYes, S.cancel, true)) {
            await deleteRecord(r.id)
            go('/')
          }
        },
      },
    }, S.detail.remove),
  )

  return page({ title: S.detail.title, back: '/' },
    h('div', { class: 'stamp-wrap' }, stampMark({ ...stampTexts(r), state: r.confirmed ? 'ok' : 'wait' })),
    h('p', { class: 'status-row' }, statusLine(r)),
    !r.confirmed && h('p', { class: 'muted' }, r.ots ? S.status.pendingHint : S.status.unstampedHint),
    r.quiet && h('p', { class: 'note warn' }, icon('warn', 20), h('span', null, S.rec.quiet)),
    h('dl', { class: 'facts' }, ...facts.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
    actions,
  )
})

route(/^\/r\/([\w-]+)\/save$/, async ([id]) => {
  const S = app.S
  const r = await getRecord(id)
  if (!r || !r.localCopy) {
    go(r ? `/r/${id}` : '/')
    return h('div')
  }
  let pieces: BlobPart[] | null = null
  const load = async () => (pieces ??= (await getPieces(r.id)) as BlobPart[])
  const mark = async () => {
    if (!r.saved) {
      r.saved = true
      await updateRecord(r.id, { saved: true })
    }
    done.disabled = false
  }
  const done: HTMLButtonElement = h('button', {
    class: 'btn',
    disabled: !r.saved,
    on: {
      click: async () => {
        if (await confirmInline(actions, S.save.confirmText, S.save.confirmYes, S.save.confirmNo)) {
          await deletePieces(r.id)
          await updateRecord(r.id, { localCopy: false })
          go(`/r/${r.id}`)
        }
      },
    },
  }, S.save.done)
  const actions = h('div', { class: 'actions' },
    h('button', { class: 'btn primary', on: { click: async () => { download(fileName(r), await load()); await mark() } } }, icon('download', 20), S.save.download),
    canShareFiles() && h('button', { class: 'btn', on: { click: async () => { if (await shareFile(fileName(r), await load())) await mark() } } }, icon('share', 20), S.save.share),
    done,
  )
  const redo = h('div', { class: 'actions' }, h('button', {
    class: 'btn quiet',
    on: {
      click: async () => {
        if (await confirmInline(redo, S.save.redoConfirm, S.save.redoYes, S.cancel, true)) {
          await deleteRecord(r.id)
          go('/record')
        }
      },
    },
  }, S.save.redo))

  return page({ title: S.save.title, back: `/r/${r.id}` },
    h('div', { class: 'stamp-wrap small' }, stampMark({ ...stampTexts(r), state: 'wait' })),
    h('p', { class: 'lead' }, S.save.text),
    h('div', { class: 'places' }, artPlaces(S.save.where)),
    h('p', { class: 'muted' }, S.save.where),
    r.quiet && h('p', { class: 'note warn' }, icon('warn', 20), h('span', null, S.rec.quiet)),
    h('p', { class: 'filename' }, icon('lock', 18), fileName(r), h('span', { class: 'muted' }, formatSize(r.fileSize))),
    actions,
    redo,
  )
})
