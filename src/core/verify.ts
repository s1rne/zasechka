import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { bitcoinAttestations, isConfirmed, parseProof, pendingAttestations, upgrade, type DetachedProof } from './ots.ts'
import { blockAt, merkleRootMatches } from './chain.ts'
import { codeWords } from './phrase.ts'
import type { RecordHeader } from './container.ts'

export interface Bound {
  height: number
  time: number
  sources: number
}

export type UpperResult =
  | { state: 'confirmed'; bound: Bound }
  | { state: 'pending'; calendars: string[] }
  | { state: 'mismatch' }
  | { state: 'offline' }

export type LowerResult =
  | { state: 'ok'; bound: Bound; words: string[] }
  | { state: 'none' }
  | { state: 'mismatch' }
  | { state: 'offline' }

export interface Verdict {
  digest: string
  hashMatches: boolean
  upper: UpperResult
  lower: LowerResult
  proof: DetachedProof
}

export async function verifyRecording(video: Uint8Array, otsBytes: Uint8Array, header: RecordHeader | null): Promise<Verdict> {
  const proof = parseProof(otsBytes)
  const digest = sha256(video)
  const hashMatches = bytesToHex(digest) === bytesToHex(proof.digest)
  if (!isConfirmed(proof)) await upgrade(proof)
  return {
    digest: bytesToHex(digest),
    hashMatches,
    upper: hashMatches ? await checkUpper(proof) : { state: 'mismatch' },
    lower: await checkLower(header),
    proof,
  }
}

async function checkUpper(proof: DetachedProof): Promise<UpperResult> {
  const atts = bitcoinAttestations(proof.timestamp)
  if (!atts.length) return { state: 'pending', calendars: pendingAttestations(proof.timestamp).map((p) => p.uri) }
  let offline = false
  for (const att of atts) {
    try {
      const { value, sources } = await blockAt(att.height)
      if (merkleRootMatches(value, att.msg)) return { state: 'confirmed', bound: { height: value.height, time: value.time, sources } }
    } catch {
      offline = true
    }
  }
  return offline ? { state: 'offline' } : { state: 'mismatch' }
}

async function checkLower(header: RecordHeader | null): Promise<LowerResult> {
  if (!header?.block) return { state: 'none' }
  try {
    const { value, sources } = await blockAt(header.block.height)
    if (value.hash !== header.block.hash) return { state: 'mismatch' }
    return { state: 'ok', bound: { height: value.height, time: value.time, sources }, words: codeWords(value.hash) }
  } catch {
    return { state: 'offline' }
  }
}
