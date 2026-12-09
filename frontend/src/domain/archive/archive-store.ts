import type { ArchiveFlags, ArchiveSnapshot, TurnoverArchiveLink } from './types'

/**
 * 档案保全专用持久层。
 * 与现行台账的 pipeline-patrol:entries 完全分开：
 *  - snapshot：单独保全的合成旧档（只读证据，任何页面动作都不会改写它）
 *  - links：班组交接原单与旧档登记编号的绑定
 *  - flags：旧档取阅、恢复写入两项可用性
 * 现行台账怎么存，旧档都不混进去；未核对的原档记录因此不会出现在现行清单里。
 */

export const ARCHIVE_STORAGE_KEYS = {
  snapshot: 'pipeline-patrol:archive:snapshot',
  links: 'pipeline-patrol:archive:turnover-links',
  flags: 'pipeline-patrol:archive:flags',
} as const

function storage(): Storage | null {
  // 每次现取：Node 单测会在导入后再安放 localStorage 垫片，运行时浏览器则始终可用。
  const holder = globalThis as unknown as { window?: { localStorage?: Storage }; localStorage?: Storage }
  const store = holder.window?.localStorage ?? holder.localStorage ?? null
  return store ?? null
}

function readJson<T>(key: string, fallback: T): T {
  const store = storage()
  if (!store) return fallback
  const raw = store.getItem(key)
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  const store = storage()
  if (!store) return
  store.setItem(key, JSON.stringify(value))
}

const DEFAULT_FLAGS: ArchiveFlags = {
  archiveReadable: true,
  restoreWritable: true,
}

export function loadSnapshot(): ArchiveSnapshot | null {
  return readJson<ArchiveSnapshot | null>(ARCHIVE_STORAGE_KEYS.snapshot, null)
}

export function saveSnapshot(snapshot: ArchiveSnapshot): void {
  writeJson(ARCHIVE_STORAGE_KEYS.snapshot, snapshot)
}

export function loadLinks(): TurnoverArchiveLink[] {
  return readJson<TurnoverArchiveLink[]>(ARCHIVE_STORAGE_KEYS.links, [])
}

export function saveLinks(links: TurnoverArchiveLink[]): void {
  writeJson(ARCHIVE_STORAGE_KEYS.links, links)
}

export function loadFlags(): ArchiveFlags {
  return { ...DEFAULT_FLAGS, ...readJson<Partial<ArchiveFlags>>(ARCHIVE_STORAGE_KEYS.flags, {}) }
}

export function saveFlags(flags: ArchiveFlags): void {
  writeJson(ARCHIVE_STORAGE_KEYS.flags, flags)
}

export function clearArchiveStorage(): void {
  const store = storage()
  if (!store) return
  Object.values(ARCHIVE_STORAGE_KEYS).forEach((key) => store.removeItem(key))
}
