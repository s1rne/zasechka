import { h, icon } from '../ui/dom.ts'
import { app, download, extFor, fileBase, formatDate, formatDuration, formatHeight, onLeave, page, route } from '../app.ts'
import { ageDecrypt, AgeError } from '../core/age.ts'
import { decodeContainer, fromBase64, type RecordHeader, type RecordTrailer } from '../core/container.ts'
import { isConfirmed, parseProof, serializeProof, upgrade, bitcoinAttestations } from '../core/ots.ts'
import { secretKeyFromPhrase } from '../core/phrase.ts'
import { makeZip } from '../core/zip.ts'
import { listRecords } from '../store.ts'
import { parseProofsFile } from '../proofs.ts'
import { phraseError, phraseInput } from './key.ts'

interface Opened {
  name: string
  header: RecordHeader
  trailer: RecordTrailer
  video: Uint8Array
  ots: Uint8Array | null
}

function guide(base: string, ext: string, hasOts: boolean, header: RecordHeader): string {
  const site = location.origin + location.pathname
  const ru = [
    'ПРОВЕРКА ЗАПИСИ',
    '',
    `Видео: ${base}.${ext}`,
    hasOts ? `Отметка времени: ${base}.${ext}.ots` : 'Отметки времени нет.',
    `Описание: ${base}.json`,
    '',
    'Способ 1. Откройте страницу',
    `  ${site}#/check`,
    '  и выберите этот архив целиком. Проверка идёт в браузере, файлы никуда не отправляются.',
    '',
    'Способ 2, без сайта. Установите клиент OpenTimestamps (pip install opentimestamps-client) и выполните',
    `  ots verify ${base}.${ext}.ots`,
    '  Он покажет блок Биткоина, в который вписан отпечаток видео. Это верхняя граница времени записи.',
    '',
    header.block
      ? `Нижняя граница: в начале видео должны прозвучать слова «${header.words.join(', ')}». Они получены из хеша блока ${header.block.height} (${header.block.hash}): последние 8 байт хеша дают 4 числа по 2 байта, каждое по модулю 1626 указывает на слово в списке Monero (русский). До появления этого блока слова знать было нельзя.`
      : 'Кодовых слов в записи нет, нижняя граница времени не доказана.',
  ]
  const en = [
    'VERIFYING THIS RECORDING',
    '',
    `Option 1. Open ${site}#/check and select this whole archive. Verification runs in the browser, nothing is uploaded.`,
    '',
    'Option 2, without the site. Install the OpenTimestamps client (pip install opentimestamps-client) and run',
    `  ots verify ${base}.${ext}.ots`,
    '  It shows the Bitcoin block that contains the fingerprint of the video: the recording existed before that block.',
    '',
    header.block
      ? `Lower bound: at the start of the video the person should say the words "${header.words.join(', ')}". They come from the hash of block ${header.block.height}, which did not exist before that moment.`
      : 'There are no code words, so the earliest possible time is not proven.',
  ]
  return [...ru, '', '', ...en, ''].join('\r\n')
}

function packageFor(o: Opened): Uint8Array {
  const base = fileBase(o.header.created)
  const ext = extFor(o.header.mime)
  const info = {
    created: o.header.created,
    sha256: o.trailer.sha256,
    durationMs: o.trailer.durationMs,
    block: o.header.block,
    words: o.header.words,
    format: o.header.format,
  }
  return makeZip([
    { name: `${base}.${ext}`, data: o.video },
    ...(o.ots ? [{ name: `${base}.${ext}.ots`, data: o.ots }] : []),
    { name: `${base}.json`, data: new TextEncoder().encode(JSON.stringify(info, null, 2)) },
    { name: 'README.txt', data: new TextEncoder().encode(guide(base, ext, !!o.ots, o.header)) },
  ])
}

route(/^\/open$/, () => {
  const S = app.S
  const urls: string[] = []
  onLeave(() => urls.forEach((u) => URL.revokeObjectURL(u)))
  const picker = h('input', { type: 'file', multiple: true, class: 'file-input', id: 'open-files' }) as HTMLInputElement
  const picked = h('p', { class: 'muted' }, S.open.pickHint)
  const entry = phraseInput()
  const isKeyFile = (f: File) => f.name.toLowerCase().endsWith('.txt')
  picker.addEventListener('change', async () => {
    const files = [...(picker.files ?? [])]
    picked.textContent = files.length ? files.map((f) => f.name).join(', ') : S.open.pickHint
    for (const f of files.filter(isKeyFile)) entry.fillText(await f.text())
  })
  const err = h('div', { class: 'error', role: 'alert' })
  const results = h('div', { class: 'results' })
  const run = h('button', { class: 'btn primary' }, S.open.run)

  run.addEventListener('click', async () => {
    err.replaceChildren()
    const files = [...(picker.files ?? [])].filter((f) => !isKeyFile(f))
    if (!files.length) {
      err.textContent = S.open.pickHint
      return
    }
    const res = entry.read()
    if (!res.ok) {
      err.textContent = phraseError(res, entry.count())
      return
    }
    run.disabled = true
    const secret = secretKeyFromPhrase(res.words)
    const opened: Opened[] = []
    const proofs = new Map<string, string>()
    const problems: string[] = []
    for (const f of files) {
      try {
        const plain = ageDecrypt(new Uint8Array(await f.arrayBuffer()), secret)
        const list = parseProofsFile(plain)
        if (list) {
          list.forEach((v, k) => proofs.set(k, v))
          continue
        }
        const { header, trailer, video } = decodeContainer(plain)
        opened.push({ name: f.name, header, trailer, video, ots: trailer.ots ? fromBase64(trailer.ots) : null })
      } catch (e) {
        const reason = e instanceof AgeError ? (e.message === 'wrong-key' ? S.open.wrongKey : e.message === 'damaged' ? S.open.damaged : S.open.notOurs) : S.open.notOurs
        problems.push(`${f.name}: ${reason}`)
      }
    }
    secret.fill(0)
    const journal = new Map((await listRecords()).filter((r) => r.ots).map((r) => [r.sha256, r.ots!]))
    for (const o of opened) {
      const best = [journal.get(o.trailer.sha256), proofs.get(o.trailer.sha256), o.trailer.ots].filter((x): x is string => !!x)
      const parsed = best.map((b) => parseProof(fromBase64(b)))
      let proof = parsed.find(isConfirmed) ?? parsed[0]
      if (proof && !isConfirmed(proof)) await upgrade(proof).catch(() => false)
      o.ots = proof ? serializeProof(proof) : null
    }
    run.disabled = false
    if (problems.length) err.replaceChildren(...problems.map((p) => h('p', null, p)))
    if (proofs.size) results.append(h('p', { class: 'muted' }, S.open.proofsLoaded(proofs.size)))
    for (const o of opened) {
      const url = URL.createObjectURL(new Blob([o.video as BlobPart], { type: o.header.mime }))
      urls.push(url)
      const confirmedAt = o.ots ? bitcoinAttestations(parseProof(o.ots).timestamp)[0] : undefined
      results.append(h('section', { class: 'opened' },
        h('h2', null, formatDate(Date.parse(o.header.created), true)),
        h('video', { src: url, controls: true, playsinline: true, preload: 'metadata', class: 'player' }),
        h('p', { class: 'muted' }, [
          formatDuration(o.trailer.durationMs),
          o.header.words.length ? o.header.words.join(', ') : null,
          confirmedAt ? S.block(formatHeight(confirmedAt.height)) : null,
        ].filter(Boolean).join('; ')),
        !o.ots && h('p', { class: 'note warn' }, icon('warn', 20), h('span', null, S.open.noProof)),
        h('div', { class: 'actions' },
          h('button', { class: 'btn primary', on: { click: () => download(`${fileBase(o.header.created)}-proof.zip`, [packageFor(o) as BlobPart], 'application/zip') } }, icon('download', 20), S.open.package),
          h('p', { class: 'muted small' }, S.open.packageHint),
          h('button', { class: 'btn', on: { click: () => download(`${fileBase(o.header.created)}.${extFor(o.header.mime)}`, [o.video as BlobPart], o.header.mime) } }, S.open.videoOnly),
        ),
      ))
    }
    if (opened.length) {
      entry.clear()
      results.scrollIntoView({ behavior: 'smooth' })
    }
  })

  return page({ title: S.open.title, back: '/' },
    h('p', { class: 'lead' }, S.open.text),
    h('p', { class: 'note warn' }, icon('warn', 20), h('span', null, S.open.warn)),
    h('div', { class: 'field' },
      h('label', { class: 'btn file', for: 'open-files' }, S.open.pick),
      picker,
      picked,
    ),
    h('h2', null, S.open.words),
    entry.el,
    err,
    h('div', { class: 'actions' }, run),
    results,
  )
})
