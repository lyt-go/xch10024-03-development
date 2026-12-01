import { SEED_ROWS } from './seed'
import type { EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'field-notebook:entries'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readStored(): Record<string, EntryRow[]> | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    return null
  }
  try {
    return JSON.parse(raw) as Record<string, EntryRow[]>
  } catch {
    return null
  }
}

function readStorage(): Record<string, EntryRow[]> {
  const fallback = clone(SEED_ROWS)
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback
  }
  const parsed = readStored()
  if (!parsed) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  // 新增的示例数据键（例如本机观察）在已有存档里也能补上；已有模块仍以存档为准。
  return { ...fallback, ...parsed }
}

let cache: Record<string, EntryRow[]> | null = null

/**
 * 从 localStorage 重新读一遍。
 *
 * 工作台可能同时开着多个窗口：另一个窗口撤回到访后，本窗口如果继续使用旧缓存，
 * 提交复核时就会把旧到访写回去，造成「撤回被覆盖」的冲突。所有读写动作开始前
 * 都先同步一次，保证按最新数据配对。
 */
export function refreshStore(): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    if (cache === null) cache = readStorage()
    return
  }
  const parsed = readStored()
  cache = parsed ? { ...clone(SEED_ROWS), ...parsed } : readStorage()
}

export function allRows(): Record<string, EntryRow[]> {
  if (cache === null) {
    cache = readStorage()
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

export function saveRows(key: string, rows: EntryRow[]): void {
  // 写入前先合并磁盘上的最新状态，避免把别的窗口刚改过的其它模块覆盖掉。
  refreshStore()
  const next = { ...allRows(), [key]: rows }
  cache = next
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}

if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      cache = null
    }
  })
}
