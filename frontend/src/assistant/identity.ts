/**
 * Member identity for the assistant page, kept in the browser's IndexedDB.
 * There is no real authentication: the member enters their ID once, the
 * backend confirms it and returns the policy, and both are remembered here.
 *
 * Falls back to an in-memory value when IndexedDB is unavailable (private
 * mode, old browsers, tests) so the page still works for the session.
 */

export interface MemberIdentity {
  member_id: string
  policy_id: string
  name: string
}

const DB_NAME = 'claims-assistant'
const STORE = 'identity'
const KEY = 'current'

let memoryFallback: MemberIdentity | null = null

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null)
    try {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve) => {
        if (!db) return resolve(undefined)
        try {
          const tx = db.transaction(STORE, mode)
          const req = op(tx.objectStore(STORE))
          req.onsuccess = () => resolve(req.result as T)
          req.onerror = () => resolve(undefined)
          tx.oncomplete = () => db.close()
        } catch {
          db.close()
          resolve(undefined)
        }
      })
  )
}

export async function loadIdentity(): Promise<MemberIdentity | null> {
  const stored = await run<MemberIdentity>('readonly', (s) => s.get(KEY))
  if (stored && stored.member_id && stored.policy_id) return stored
  return memoryFallback
}

export async function saveIdentity(identity: MemberIdentity): Promise<void> {
  memoryFallback = identity
  await run('readwrite', (s) => s.put(identity, KEY))
}

export async function clearIdentity(): Promise<void> {
  memoryFallback = null
  await run('readwrite', (s) => s.delete(KEY))
}
