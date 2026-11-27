// What goes inside the encrypted file:
//   "ZSK1" | u32 header length | header JSON | video | trailer JSON | u32 trailer length | "ZSKE"
// The header is known before recording, the trailer (hash and timestamp) only after.
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js'

const START = utf8ToBytes('ZSK1')
const END = utf8ToBytes('ZSKE')

export interface RecordHeader {
  format: 'zasechka/1'
  created: string
  mime: string
  block: { height: number; hash: string; time: number } | null
  words: string[]
}

export interface RecordTrailer {
  sha256: string
  size: number
  durationMs: number
  ots: string | null
}

function u32(n: number): Uint8Array {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setUint32(0, n)
  return b
}

export function encodeHeader(h: RecordHeader): Uint8Array {
  const json = utf8ToBytes(JSON.stringify(h))
  return concatBytes(START, u32(json.length), json)
}

export function encodeTrailer(t: RecordTrailer): Uint8Array {
  const json = utf8ToBytes(JSON.stringify(t))
  return concatBytes(json, u32(json.length), END)
}

export class ContainerError extends Error {}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

export function decodeContainer(data: Uint8Array): { header: RecordHeader; video: Uint8Array; trailer: RecordTrailer } {
  if (data.length < 16 || !same(data.subarray(0, 4), START) || !same(data.subarray(-4), END)) throw new ContainerError('format')
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const headLen = view.getUint32(4)
  const tailLen = view.getUint32(data.length - 8)
  const videoStart = 8 + headLen
  const videoEnd = data.length - 8 - tailLen
  if (videoEnd < videoStart) throw new ContainerError('format')
  const text = new TextDecoder()
  const header = JSON.parse(text.decode(data.subarray(8, videoStart))) as RecordHeader
  const trailer = JSON.parse(text.decode(data.subarray(videoEnd, data.length - 8))) as RecordTrailer
  if (header.format !== 'zasechka/1') throw new ContainerError('format')
  return { header, video: data.subarray(videoStart, videoEnd), trailer }
}

export function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

export function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
}
