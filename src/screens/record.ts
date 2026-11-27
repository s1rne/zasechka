import { bytesToHex } from '@noble/hashes/utils.js'
import { h, icon } from '../ui/dom.ts'
import { stampMark } from '../ui/stamp.ts'
import { app, formatClock, formatHeight, go, isIos, onLeave, page, progress, route } from '../app.ts'
import { artRecord } from '../ui/art.ts'
import { latestBlock, type Block } from '../core/chain.ts'
import { codeWords } from '../core/phrase.ts'
import { serializeProof, stamp } from '../core/ots.ts'
import { toBase64, type RecordHeader } from '../core/container.ts'
import { holdScreen, levelMeter, MAX_MS, openCamera, SealedRecording, stopStream, type CameraError } from '../recorder.ts'
import { deletePieces, listRecords, putRecord } from '../store.ts'
import { stampTexts } from './detail.ts'

route(/^\/record$/, async () => {
  const S = app.S
  if (!app.lock) {
    go('/key')
    return h('div')
  }
  const lock = app.lock
  const stage = h('div', { class: 'stage' })
  const first = (await listRecords()).length === 0
  const root = page({ title: S.rec.title, back: '/', className: 'rec' }, first && progress(2), stage)

  let stream: MediaStream | null = null
  let meter: ReturnType<typeof levelMeter> | null = null
  let facing: 'user' | 'environment' = 'user'
  let block: Block | null = null
  let blockState: 'loading' | 'ok' | 'failed' | 'skipped' = 'loading'
  let recording: SealedRecording | null = null
  let sealing = false
  let id = ''
  let frame = 0
  let release = () => {}
  let header: RecordHeader | null = null
  let interrupted = false

  const abort = () => {
    cancelAnimationFrame(frame)
    release()
    meter?.close()
    meter = null
    stopStream(stream)
    stream = null
    if (recording && !sealing) {
      recording.stop().catch(() => {}).finally(() => deletePieces(id))
      recording = null
    }
  }
  onLeave(abort)

  const wordSlot = h('span', { class: 'codewords-list' })
  const why = h('p', { class: 'script-why' })
  const failed = h('div', { class: 'script-failed', hidden: true },
    h('p', { class: 'note warn' }, icon('warn', 20), h('span', null, S.rec.wordsFailed)),
    h('div', { class: 'row' },
      h('button', { class: 'btn', on: { click: () => fetchBlock() } }, S.retry),
      h('button', { class: 'btn quiet', on: { click: () => { blockState = 'skipped'; drawWords(); updateStart() } } }, S.rec.wordsSkip),
    ),
  )
  const wordsItem = h('li', null, h('span', null, S.rec.scriptWords), wordSlot)
  const script = h('section', { class: 'script', 'aria-live': 'polite' },
    h('h2', { class: 'script-title' }, S.rec.scriptTitle),
    h('ol', null, h('li', null, S.rec.scriptName), wordsItem, h('li', null, S.rec.scriptMain)),
    why,
    failed,
  )
  const drawWords = () => {
    const ok = blockState === 'ok' && block
    wordsItem.hidden = blockState === 'skipped' || blockState === 'failed'
    failed.hidden = blockState !== 'failed'
    wordSlot.replaceChildren(...(ok ? codeWords(block!.hash).map((w) => h('span', null, w)) : [h('span', { class: 'muted' }, S.rec.wordsLoading)]))
    why.textContent = ok ? S.rec.wordsWhy(formatHeight(block!.height)) : ''
  }
  const fetchBlock = () => {
    blockState = 'loading'
    drawWords()
    updateStart()
    latestBlock()
      .then(({ value }) => { block = value; blockState = 'ok' })
      .catch(() => { blockState = 'failed' })
      .finally(() => { drawWords(); updateStart() })
  }

  const video = h('video', { class: 'preview', autoplay: true, muted: true, playsinline: true }) as HTMLVideoElement
  video.muted = true
  const level = h('div', { class: 'level', 'aria-hidden': 'true' }, h('span'))
  const silent = h('p', { class: 'mic-silent', hidden: true }, icon('mic', 18), S.rec.micSilent)
  const clock = h('p', { class: 'clock', hidden: true }, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', { class: 't' }, '0:00'))
  const flip = h('button', { class: 'btn round', 'aria-label': S.rec.flip, on: { click: () => { facing = facing === 'user' ? 'environment' : 'user'; startCamera() } } }, icon('flip'))
  const startBtn = h('button', { class: 'rec-button', 'aria-label': S.rec.start, on: { click: () => (recording ? finish() : begin()) } }, h('span'))
  const startLabel = h('span', { class: 'rec-label' }, S.rec.start)
  const updateStart = () => {
    startBtn.disabled = !recording && (!stream || blockState === 'loading' || blockState === 'failed')
  }

  let quietFrames = 0
  let loudest = 0
  const tickMeter = () => {
    if (!meter) return
    const v = meter.read()
    loudest = Math.max(loudest, v)
    ;(level.firstChild as HTMLElement).style.transform = `scaleX(${Math.max(0.02, v)})`
    quietFrames = v < 0.02 ? quietFrames + 1 : 0
    silent.hidden = quietFrames < 180
    if (recording) {
      const ms = recording.elapsed()
      const left = Math.ceil((MAX_MS - ms) / 1000)
      clock.querySelector('.t')!.textContent = left <= 30 ? S.rec.left(left) : formatClock(ms)
      if (ms >= MAX_MS) finish()
    }
    frame = requestAnimationFrame(tickMeter)
  }

  const showError = (err: CameraError) => {
    const help = err === 'denied' ? (isIos() ? S.rec.deniedIos : S.rec.deniedAndroid) : null
    stage.replaceChildren(
      h('div', { class: 'note warn block' }, icon('warn', 20), h('div', null,
        h('p', null, S.rec[err]),
        help && h('p', null, help),
      )),
      h('div', { class: 'actions' }, h('button', { class: 'btn', on: { click: startCamera } }, S.retry)),
    )
  }

  const camera = () => {
    stage.replaceChildren(
      script,
      h('div', { class: 'viewfinder' }, video, clock, silent, level),
      h('div', { class: 'controls' }, flip, h('div', { class: 'rec-wrap' }, startBtn, startLabel), h('span', { class: 'spacer' })),
    )
  }

  async function startCamera() {
    meter?.close()
    stopStream(stream)
    try {
      stream = await openCamera(facing)
    } catch (e) {
      stream = null
      return showError(e as CameraError)
    }
    if (!stage.querySelector('.viewfinder')) camera()
    video.srcObject = stream
    video.classList.toggle('mirror', facing === 'user')
    meter = levelMeter(stream)
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(tickMeter)
    updateStart()
  }

  async function begin() {
    if (!stream || recording) return
    id = crypto.randomUUID()
    header = {
      format: 'zasechka/1' as const,
      created: new Date().toISOString(),
      mime: '',
      block: blockState === 'ok' && block ? { height: block.height, hash: block.hash, time: block.time } : null,
      words: blockState === 'ok' && block ? codeWords(block.hash) : [],
    }
    recording = new SealedRecording(stream, id, lock, header)
    loudest = 0
    release = await holdScreen()
    recording.start()
    root.classList.add('recording')
    flip.disabled = true
    clock.hidden = false
    startBtn.setAttribute('aria-label', S.rec.stop)
    startLabel.textContent = S.rec.stop
    updateStart()
    document.addEventListener('visibilitychange', onHide)
    onLeave(() => document.removeEventListener('visibilitychange', onHide))
  }

  const onHide = () => {
    if (document.hidden && recording && !sealing) {
      interrupted = true
      finish()
    }
  }

  async function finish() {
    if (!recording || sealing) return
    sealing = true
    const rec = recording
    const head = header!
    document.removeEventListener('visibilitychange', onHide)
    cancelAnimationFrame(frame)
    release()
    const result = await rec.stop()
    meter?.close()
    meter = null
    stopStream(stream)
    stream = null
    root.classList.remove('recording')

    const steps = h('ol', { class: 'seal-steps' })
    const step = (text: string, state: 'ok' | 'wait' | 'bad') => {
      const li = h('li', { class: state }, icon(state === 'ok' ? 'check' : state === 'bad' ? 'warn' : 'clock', 20), h('span', null, text))
      steps.append(li)
      return li
    }
    stage.replaceChildren(h('h2', { class: 'seal-title' }, S.rec.sealing))
    if (interrupted) stage.append(h('p', { class: 'note warn' }, icon('warn', 20), h('span', null, S.rec.interrupted)))
    stage.append(steps)
    step(S.rec.stepHash, 'ok')
    const stampStep = step(S.rec.stepStampWait, 'wait')
    let ots: string | null = null
    try {
      ots = toBase64(serializeProof(await stamp(result.sha256)))
      stampStep.replaceWith(step(S.rec.stepStamp, 'ok'))
    } catch {
      stampStep.replaceWith(step(S.rec.stepStampFail, 'bad'))
    }
    const fileSize = await rec.finish({ sha256: bytesToHex(result.sha256), size: result.size, durationMs: result.durationMs, ots })
    step(S.rec.stepLock, 'ok')
    const entry = {
      id,
      created: head.created,
      mime: rec.recordedMime,
      durationMs: result.durationMs,
      size: result.size,
      fileSize,
      sha256: bytesToHex(result.sha256),
      block: head.block,
      words: head.words,
      ots,
      confirmed: null,
      saved: false,
      localCopy: true,
      proofsExported: false,
      quiet: loudest < 0.05,
    }
    await putRecord(entry)
    recording = null
    const mark = stampMark({ ...stampTexts(entry), state: 'wait' })
    mark.classList.add('pressed')
    stage.append(h('div', { class: 'stamp-wrap' }, mark))
    setTimeout(() => go(`/r/${id}/save`), matchMedia('(prefers-reduced-motion: reduce)').matches ? 600 : 1400)
  }

  drawWords()
  fetchBlock()
  stage.replaceChildren(
    h('div', { class: 'ask' },
      h('div', { class: 'slide-art' }, artRecord(S.rec.askTitle)),
      h('h2', null, S.rec.askTitle),
      h('p', null, S.rec.askText),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', on: { click: startCamera } }, S.rec.askButton)),
    ),
  )
  navigator.permissions?.query({ name: 'camera' as PermissionName }).then((p) => {
    if (p.state === 'granted' && !stream) startCamera()
  }).catch(() => {})
  return root
})
