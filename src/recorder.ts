import { sha256 } from '@noble/hashes/sha2.js'
import { AgeEncryptor } from './core/age.ts'
import { encodeHeader, encodeTrailer, type RecordHeader, type RecordTrailer } from './core/container.ts'
import { putPiece } from './store.ts'

export const MAX_MS = 10 * 60 * 1000

const TYPES = ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']

export function pickMime(): string {
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? ''
}

export type CameraError = 'denied' | 'missing' | 'busy' | 'unsupported'

export async function openCamera(facing: 'user' | 'environment'): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw 'unsupported' satisfies CameraError
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      audio: { echoCancellation: true, noiseSuppression: true },
    })
  } catch (e) {
    const name = (e as DOMException).name
    if (name === 'NotAllowedError' || name === 'SecurityError') throw 'denied' satisfies CameraError
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw 'missing' satisfies CameraError
    if (name === 'NotReadableError' || name === 'AbortError') throw 'busy' satisfies CameraError
    throw 'unsupported' satisfies CameraError
  }
}

export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop())
}

// Microphone level from 0 to 1, read on every animation frame by the caller.
export function levelMeter(stream: MediaStream): { read: () => number; close: () => void } {
  const ctx = new AudioContext()
  const src = ctx.createMediaStreamSource(stream)
  const an = ctx.createAnalyser()
  an.fftSize = 512
  src.connect(an)
  const buf = new Uint8Array(an.fftSize)
  return {
    read() {
      an.getByteTimeDomainData(buf)
      let peak = 0
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128))
      return Math.min(1, peak / 64)
    },
    close() {
      ctx.close()
    },
  }
}


// Records into encrypted pieces. Plain video exists only in the small chunks the
// browser hands over each second; each is hashed, encrypted, stored and dropped.
export class SealedRecording {
  readonly mime: string
  private rec: MediaRecorder
  private enc: AgeEncryptor
  private hasher = sha256.create()
  private queue: Promise<void> = Promise.resolve()
  private seq = 0
  private size = 0
  private fileSize = 0
  private startedAt = 0
  private stoppedAt = 0
  private failed: unknown = null
  private id: string

  constructor(stream: MediaStream, id: string, recipient: Uint8Array, header: RecordHeader) {
    this.id = id
    this.mime = pickMime()
    this.rec = new MediaRecorder(stream, { mimeType: this.mime || undefined, videoBitsPerSecond: 1_500_000, audioBitsPerSecond: 96_000 })
    this.enc = new AgeEncryptor(recipient)
    const head = encodeHeader({ ...header, mime: this.recordedMime })
    this.queue = this.write(this.enc.header).then(() => this.writeAll(this.enc.push(head)))
    this.rec.ondataavailable = (e) => {
      if (!e.data.size) return
      const blob = e.data
      this.queue = this.queue.then(async () => {
        const chunk = new Uint8Array(await blob.arrayBuffer())
        this.hasher.update(chunk)
        this.size += chunk.length
        await this.writeAll(this.enc.push(chunk))
      }).catch((err) => {
        this.failed = err
      })
    }
  }

  get recordedMime(): string {
    return this.rec.mimeType || this.mime
  }

  start() {
    this.startedAt = performance.now()
    this.rec.start(1000)
  }

  elapsed(): number {
    return (this.stoppedAt || performance.now()) - this.startedAt
  }

  get bytes(): number {
    return this.size
  }

  async stop(): Promise<{ sha256: Uint8Array; size: number; durationMs: number }> {
    if (this.rec.state !== 'inactive') {
      const stopped = new Promise<void>((resolve) => this.rec.addEventListener('stop', () => resolve(), { once: true }))
      this.rec.stop()
      await stopped
    }
    this.stoppedAt ||= performance.now()
    await this.queue
    if (this.failed) throw this.failed
    return { sha256: this.hasher.digest(), size: this.size, durationMs: Math.round(this.elapsed()) }
  }

  // Returns the size of the encrypted file.
  async finish(trailer: RecordTrailer): Promise<number> {
    await this.writeAll(this.enc.push(encodeTrailer(trailer)))
    await this.write(this.enc.finish())
    return this.fileSize
  }

  private async writeAll(chunks: Uint8Array[]) {
    for (const c of chunks) await this.write(c)
  }

  private write(chunk: Uint8Array): Promise<void> {
    this.fileSize += chunk.length
    return putPiece(this.id, this.seq++, chunk)
  }
}

export async function holdScreen(): Promise<() => void> {
  try {
    const lock = await navigator.wakeLock?.request('screen')
    return () => lock?.release()
  } catch {
    return () => {}
  }
}
