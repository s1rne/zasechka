import { hexToBytes } from '@noble/hashes/utils.js'
import { AgeEncryptor } from './core/age.ts'
import { blockAt, merkleRootMatches } from './core/chain.ts'
import { fromBase64, toBase64 } from './core/container.ts'
import { bitcoinAttestations, isConfirmed, parseProof, serializeProof, stamp, upgrade } from './core/ots.ts'
import { listRecords, updateRecord, type RecordEntry } from './store.ts'

export const PROOFS_FORMAT = 'zasechka-proofs/1'

let running: Promise<boolean> | null = null

// Stamps records that were made offline and fetches Bitcoin confirmations for the
// rest. Returns true when any record changed.
export function refreshProofs(): Promise<boolean> {
  running ??= (async () => {
    let changed = false
    for (const r of await listRecords()) {
      if (r.confirmed) continue
      try {
        if (!r.ots) {
          const proof = await stamp(hexToBytes(r.sha256))
          await updateRecord(r.id, { ots: toBase64(serializeProof(proof)) })
          changed = true
          continue
        }
        const proof = parseProof(fromBase64(r.ots))
        if (!isConfirmed(proof) && !(await upgrade(proof))) continue
        const confirmed = await confirmedBound(proof)
        if (!confirmed) continue
        await updateRecord(r.id, { ots: toBase64(serializeProof(proof)), confirmed, proofsExported: false })
        changed = true
      } catch {
        // offline or a calendar hiccup; the next refresh tries again
      }
    }
    return changed
  })().finally(() => {
    running = null
  })
  return running
}

async function confirmedBound(proof: ReturnType<typeof parseProof>): Promise<{ height: number; time: number } | null> {
  for (const att of bitcoinAttestations(proof.timestamp)) {
    const { value } = await blockAt(att.height)
    if (merkleRootMatches(value, att.msg)) return { height: value.height, time: value.time }
  }
  return null
}

export function proofsFile(records: RecordEntry[], lock: Uint8Array): Uint8Array[] {
  const items = records.filter((r) => r.ots).map((r) => ({ sha256: r.sha256, created: r.created, ots: r.ots }))
  const json = new TextEncoder().encode(JSON.stringify({ format: PROOFS_FORMAT, items }))
  const enc = new AgeEncryptor(lock)
  return [enc.header, ...enc.push(json), enc.finish()]
}

export function parseProofsFile(plain: Uint8Array): Map<string, string> | null {
  if (plain[0] !== 0x7b) return null
  try {
    const data = JSON.parse(new TextDecoder().decode(plain))
    if (data.format !== PROOFS_FORMAT) return null
    return new Map((data.items as { sha256: string; ots: string }[]).map((i) => [i.sha256, i.ots]))
  } catch {
    return null
  }
}
