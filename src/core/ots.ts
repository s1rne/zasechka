// OpenTimestamps proofs (https://opentimestamps.org): building, serializing,
// upgrading and checking against Bitcoin block headers. Files produced here are
// read by the reference `ots` client.
import { sha256 } from '@noble/hashes/sha2.js'
import { sha1, ripemd160 } from '@noble/hashes/legacy.js'
import { keccak_256 } from '@noble/hashes/sha3.js'
import { bytesToHex, concatBytes, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js'

const MAGIC = hexToBytes('004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294')
const TAG_BITCOIN = '0588960d73d71901'
const TAG_PENDING = '83dfe30d2ef90c8e'

export const CALENDARS = [
  'https://a.pool.opentimestamps.org',
  'https://b.pool.opentimestamps.org',
  'https://a.pool.eternitywall.com',
]

type Op =
  | { kind: 'sha256' | 'sha1' | 'ripemd160' | 'keccak256' | 'reverse' | 'hexlify' }
  | { kind: 'append' | 'prepend'; arg: Uint8Array }

export type Attestation =
  | { kind: 'bitcoin'; height: number }
  | { kind: 'pending'; uri: string }
  | { kind: 'unknown'; tag: string; payload: Uint8Array }

export interface Timestamp {
  msg: Uint8Array
  attestations: Attestation[]
  ops: { op: Op; next: Timestamp }[]
}

export class OtsError extends Error {}

const UNARY: Record<number, Op['kind']> = { 0x08: 'sha256', 0x02: 'sha1', 0x03: 'ripemd160', 0x67: 'keccak256', 0xf2: 'reverse', 0xf3: 'hexlify' }
const UNARY_TAG = Object.fromEntries(Object.entries(UNARY).map(([k, v]) => [v, Number(k)]))

function apply(op: Op, msg: Uint8Array): Uint8Array {
  switch (op.kind) {
    case 'sha256': return sha256(msg)
    case 'sha1': return sha1(msg)
    case 'ripemd160': return ripemd160(msg)
    case 'keccak256': return keccak_256(msg)
    case 'reverse': return msg.slice().reverse()
    case 'hexlify': return utf8ToBytes(bytesToHex(msg))
    case 'append': return concatBytes(msg, op.arg)
    case 'prepend': return concatBytes(op.arg, msg)
  }
}

class Reader {
  pos = 0
  private buf: Uint8Array
  constructor(buf: Uint8Array) {
    this.buf = buf
  }
  byte(): number {
    if (this.pos >= this.buf.length) throw new OtsError('truncated')
    return this.buf[this.pos++]
  }
  bytes(n: number): Uint8Array {
    if (this.pos + n > this.buf.length) throw new OtsError('truncated')
    const out = this.buf.subarray(this.pos, this.pos + n)
    this.pos += n
    return out
  }
  varuint(): number {
    let value = 0
    let shift = 0
    for (;;) {
      const b = this.byte()
      value += (b & 0x7f) * 2 ** shift
      if (!(b & 0x80)) return value
      shift += 7
      if (shift > 49) throw new OtsError('bad-number')
    }
  }
  varbytes(max = 8192): Uint8Array {
    const n = this.varuint()
    if (n > max) throw new OtsError('too-long')
    return this.bytes(n)
  }
  get done(): boolean {
    return this.pos >= this.buf.length
  }
}

class Writer {
  private parts: Uint8Array[] = []
  byte(b: number) { this.parts.push(Uint8Array.of(b)) }
  bytes(b: Uint8Array) { this.parts.push(b) }
  varuint(n: number) {
    const out: number[] = []
    do {
      let b = n % 128
      n = Math.floor(n / 128)
      if (n > 0) b |= 0x80
      out.push(b)
    } while (n > 0)
    this.parts.push(Uint8Array.from(out))
  }
  varbytes(b: Uint8Array) { this.varuint(b.length); this.bytes(b) }
  result(): Uint8Array { return concatBytes(...this.parts) }
}

function readOp(r: Reader, tag: number): Op {
  if (tag in UNARY) return { kind: UNARY[tag] } as Op
  if (tag === 0xf0) return { kind: 'append', arg: r.varbytes(4096) }
  if (tag === 0xf1) return { kind: 'prepend', arg: r.varbytes(4096) }
  throw new OtsError('unknown-op')
}

function readAttestation(r: Reader): Attestation {
  const tag = bytesToHex(r.bytes(8))
  const payload = r.varbytes()
  const inner = new Reader(payload)
  if (tag === TAG_BITCOIN) return { kind: 'bitcoin', height: inner.varuint() }
  if (tag === TAG_PENDING) return { kind: 'pending', uri: new TextDecoder().decode(inner.varbytes(1000)) }
  return { kind: 'unknown', tag, payload }
}

function readTimestamp(r: Reader, msg: Uint8Array, depth = 0): Timestamp {
  if (depth > 256) throw new OtsError('too-deep')
  const ts: Timestamp = { msg, attestations: [], ops: [] }
  const branch = (tag: number) => {
    if (tag === 0x00) {
      ts.attestations.push(readAttestation(r))
    } else {
      const op = readOp(r, tag)
      ts.ops.push({ op, next: readTimestamp(r, apply(op, msg), depth + 1) })
    }
  }
  let tag = r.byte()
  while (tag === 0xff) {
    branch(r.byte())
    tag = r.byte()
  }
  branch(tag)
  return ts
}

function writeOp(w: Writer, op: Op) {
  if (op.kind === 'append' || op.kind === 'prepend') {
    w.byte(op.kind === 'append' ? 0xf0 : 0xf1)
    w.varbytes(op.arg)
  } else {
    w.byte(UNARY_TAG[op.kind])
  }
}

function writeAttestation(w: Writer, a: Attestation) {
  const inner = new Writer()
  if (a.kind === 'bitcoin') {
    w.bytes(hexToBytes(TAG_BITCOIN))
    inner.varuint(a.height)
  } else if (a.kind === 'pending') {
    w.bytes(hexToBytes(TAG_PENDING))
    inner.varbytes(utf8ToBytes(a.uri))
  } else {
    w.bytes(hexToBytes(a.tag))
    inner.bytes(a.payload)
  }
  w.varbytes(inner.result())
}

function writeTimestamp(w: Writer, ts: Timestamp) {
  const branches: (() => void)[] = [
    ...ts.attestations.map((a) => () => { w.byte(0x00); writeAttestation(w, a) }),
    ...ts.ops.map(({ op, next }) => () => { writeOp(w, op); writeTimestamp(w, next) }),
  ]
  if (!branches.length) throw new OtsError('empty')
  branches.forEach((write, i) => {
    if (i < branches.length - 1) w.byte(0xff)
    write()
  })
}

export interface DetachedProof {
  digest: Uint8Array
  timestamp: Timestamp
}

export function parseProof(bytes: Uint8Array): DetachedProof {
  const r = new Reader(bytes)
  const magic = r.bytes(MAGIC.length)
  if (bytesToHex(magic) !== bytesToHex(MAGIC)) throw new OtsError('not-ots')
  if (r.varuint() !== 1) throw new OtsError('version')
  if (r.byte() !== 0x08) throw new OtsError('not-sha256')
  const digest = r.bytes(32).slice()
  const timestamp = readTimestamp(r, digest)
  if (!r.done) throw new OtsError('trailing-data')
  return { digest, timestamp }
}

export function serializeProof(proof: DetachedProof): Uint8Array {
  const w = new Writer()
  w.bytes(MAGIC)
  w.varuint(1)
  w.byte(0x08)
  w.bytes(proof.digest)
  writeTimestamp(w, proof.timestamp)
  return w.result()
}

export function walk(ts: Timestamp, visit: (node: Timestamp) => void) {
  visit(ts)
  for (const { next } of ts.ops) walk(next, visit)
}

export function bitcoinAttestations(ts: Timestamp): { height: number; msg: Uint8Array }[] {
  const out: { height: number; msg: Uint8Array }[] = []
  walk(ts, (n) => n.attestations.forEach((a) => a.kind === 'bitcoin' && out.push({ height: a.height, msg: n.msg })))
  return out.sort((a, b) => a.height - b.height)
}

export function pendingAttestations(ts: Timestamp): { uri: string; node: Timestamp }[] {
  const out: { uri: string; node: Timestamp }[] = []
  walk(ts, (n) => n.attestations.forEach((a) => a.kind === 'pending' && out.push({ uri: a.uri, node: n })))
  return out
}

function isCalendarUri(uri: string): boolean {
  return /^https:\/\/[a-z0-9.-]+(:\d+)?(\/[a-zA-Z0-9_./-]*)?$/.test(uri) && uri.length < 1000
}

async function fetchTimestamp(url: string, init: RequestInit, msg: Uint8Array, timeoutMs: number): Promise<Timestamp | null> {
  try {
    const res = await fetch(url, { ...init, headers: { Accept: 'application/vnd.opentimestamps.v1' }, signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) return null
    const r = new Reader(new Uint8Array(await res.arrayBuffer()))
    const ts = readTimestamp(r, msg)
    return r.done ? ts : null
  } catch {
    return null
  }
}

// Sends a nonce-salted commitment, not the digest itself, so calendars never see the
// fingerprint of the file. At least one calendar has to answer.
export async function stamp(digest: Uint8Array, calendars = CALENDARS, timeoutMs = 15000): Promise<DetachedProof> {
  const nonce = randomBytes(16)
  const salted = concatBytes(digest, nonce)
  const commitment = sha256(salted)
  const answers = await Promise.all(
    calendars.map((c) => fetchTimestamp(`${c}/digest`, { method: 'POST', body: commitment }, commitment, timeoutMs)),
  )
  const ok = answers.filter((a): a is Timestamp => a !== null)
  if (!ok.length) throw new OtsError('no-calendar')
  const tip: Timestamp = {
    msg: commitment,
    attestations: ok.flatMap((a) => a.attestations),
    ops: ok.flatMap((a) => a.ops),
  }
  const salt: Timestamp = { msg: salted, attestations: [], ops: [{ op: { kind: 'sha256' }, next: tip }] }
  return {
    digest,
    timestamp: { msg: digest, attestations: [], ops: [{ op: { kind: 'append', arg: nonce }, next: salt }] },
  }
}

// Asks each calendar for the finished path to a Bitcoin block and replaces its pending
// entry with that path. Returns true when the proof changed.
export async function upgrade(proof: DetachedProof, timeoutMs = 15000): Promise<boolean> {
  let changed = false
  const pending = pendingAttestations(proof.timestamp)
  await Promise.all(
    pending.map(async ({ uri, node }) => {
      if (!isCalendarUri(uri)) return
      const got = await fetchTimestamp(`${uri}/timestamp/${bytesToHex(node.msg)}`, {}, node.msg, timeoutMs)
      if (!got || !bitcoinAttestations(got).length) return
      node.ops.push(...got.ops)
      node.attestations.push(...got.attestations.filter((a) => a.kind !== 'pending'))
      node.attestations = node.attestations.filter((a) => !(a.kind === 'pending' && a.uri === uri))
      changed = true
    }),
  )
  return changed
}

export function isConfirmed(proof: DetachedProof): boolean {
  return bitcoinAttestations(proof.timestamp).length > 0
}
