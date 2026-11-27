// Everything kept in the browser. None of it can open a recording: the lock is a
// public key, the journal holds dates, hashes and timestamps, and local copies are
// already encrypted.
export interface Bound {
  height: number
  time: number
}

export interface RecordEntry {
  id: string
  created: string
  mime: string
  durationMs: number
  size: number
  fileSize: number
  sha256: string
  block: (Bound & { hash: string }) | null
  words: string[]
  ots: string | null
  confirmed: Bound | null
  saved: boolean
  localCopy: boolean
  proofsExported: boolean
  quiet: boolean
}

const DB = 'zasechka'

let dbPromise: Promise<IDBDatabase> | undefined

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      const d = req.result
      d.createObjectStore('settings')
      d.createObjectStore('records', { keyPath: 'id' })
      d.createObjectStore('pieces', { keyPath: ['id', 'seq'] })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function store(name: string, mode: IDBTransactionMode = 'readonly'): Promise<IDBObjectStore> {
  return (await db()).transaction(name, mode).objectStore(name)
}

export async function getSetting<T>(key: string): Promise<T | undefined> {
  return done((await store('settings')).get(key))
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await done((await store('settings', 'readwrite')).put(value, key))
}

export async function listRecords(): Promise<RecordEntry[]> {
  const all = (await done((await store('records')).getAll())) as RecordEntry[]
  return all.sort((a, b) => b.created.localeCompare(a.created))
}

export async function getRecord(id: string): Promise<RecordEntry | undefined> {
  return done((await store('records')).get(id))
}

export async function putRecord(r: RecordEntry): Promise<void> {
  await done((await store('records', 'readwrite')).put(r))
}

export async function updateRecord(id: string, patch: Partial<RecordEntry>): Promise<RecordEntry | undefined> {
  const r = await getRecord(id)
  if (!r) return undefined
  const next = { ...r, ...patch }
  await putRecord(next)
  return next
}

export async function deleteRecord(id: string): Promise<void> {
  await deletePieces(id)
  await done((await store('records', 'readwrite')).delete(id))
}

export async function putPiece(id: string, seq: number, data: Uint8Array): Promise<void> {
  await done((await store('pieces', 'readwrite')).put({ id, seq, data }))
}

export async function getPieces(id: string): Promise<Uint8Array[]> {
  const range = IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER])
  const rows = (await done((await store('pieces')).getAll(range))) as { seq: number; data: Uint8Array }[]
  return rows.sort((a, b) => a.seq - b.seq).map((r) => r.data)
}

export async function deletePieces(id: string): Promise<void> {
  const range = IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER])
  await done((await store('pieces', 'readwrite')).delete(range))
}

export async function wipeAll(): Promise<void> {
  const d = await db()
  d.close()
  dbPromise = undefined
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB)
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error)
    req.onblocked = () => resolve()
  })
  try {
    localStorage.clear()
  } catch {
    // storage may be disabled
  }
}
