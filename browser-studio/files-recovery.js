// Header writes, new samples and reclamation are one IndexedDB transaction.
// If quota is exhausted the previous readable snapshot remains in place.
export function recoveryStore() {
  const connect = () =>
    new Promise((resolve, reject) => {
      const open = indexedDB.open('cure8-studio-recovery', 1)
      open.onupgradeneeded = () => {
        open.result.createObjectStore('projects', { keyPath: 'key' })
        open.result.createObjectStore('samples')
      }
      open.onerror = () => reject(open.error)
      open.onsuccess = () => resolve(open.result)
    })

  async function transaction(write, run) {
    const db = await connect()
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(['projects', 'samples'], write ? 'readwrite' : 'readonly')
        let result
        tx.oncomplete = () => resolve(result)
        tx.onabort = () =>
          reject(
            Error(
              tx.error?.name === 'QuotaExceededError'
                ? 'Browser storage is full. Download your project and clear older recovery copies.'
                : 'Browser storage is unavailable. Download your project to keep a copy.',
            ),
          )
        run(tx.objectStore('projects'), tx.objectStore('samples'), (value) => {
          result = value
        })
      })
    } finally {
      db.close()
    }
  }

  const newest = (a, b) => b.time - a.time
  return {
    save(key, packed, bank, active) {
      return transaction(true, (projects, samples) => {
        const row = { key, time: Date.now(), ...packed }
        projects.put(row)
        const list = projects.getAll()
        const keys = samples.getAllKeys()
        keys.onsuccess = () => {
          const stored = new Set(keys.result)
          for (const id of row.ids) if (!stored.has(id)) samples.put(bank.get(id), id)
          const retained = new Set(row.ids)
          let closed = 0
          for (const entry of list.result.sort(newest)) {
            if (active.has(entry.key) || ++closed <= 16) {
              for (const id of entry.ids) retained.add(id)
            } else projects.delete(entry.key)
          }
          for (const id of stored) if (!retained.has(id)) samples.delete(id)
        }
      })
    },
    list() {
      return transaction(false, (projects, _, set) => {
        const list = projects.getAll()
        list.onsuccess = () =>
          set(list.result.sort(newest).map(({ key, time, bytes }) => ({ key, time, bytes })))
      })
    },
    read(key) {
      return transaction(false, (projects, samples, set) => {
        const find = projects.get(key)
        find.onsuccess = () => {
          const row = find.result
          if (!row) return
          const bank = new Map()
          set({ row, bank })
          for (const id of row.ids) {
            const item = samples.get(id)
            item.onsuccess = () => bank.set(id, item.result)
          }
        }
      })
    },
    clear() {
      return transaction(true, (projects, samples) => {
        projects.clear()
        samples.clear()
      })
    },
  }
}
