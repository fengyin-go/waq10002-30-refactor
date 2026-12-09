import type { EntryRow } from '@/data/types'

/**
 * 档案保全与旧档恢复共用域。
 * 承包商日志与班组交接两个模块共用同一套保全快照、完整性核对与恢复写入规则，
 * 现行台账（local-store 中的各模块记录）照常独立保存，本域不改动其编号与登记流程。
 */

/** 保全下来的单条旧档记载，结构与现行台账行一致，另附完整性标记。 */
export type ArchiveRecord = EntryRow & {
  /** 截断段里的残缺记载，不能充作旧档证据。 */
  truncated?: boolean
  /** 应急演练直达后混入的样例记载，不能充作旧档证据。 */
  sample?: boolean
}

/** 一个业务模块的保全旧档；应急演练段截断的模块带截断/样例替换标记。 */
export type ArchiveModule = {
  key: string
  name: string
  /** 该模块在合成试验的应急演练段被截断。 */
  truncated: boolean
  /** 直达应急演练后原档被样例数据替换。 */
  sampleReplaced: boolean
  records: ArchiveRecord[]
}

/** 单独保全的合成旧档快照，与现行台账完全分开存储。 */
export type ArchiveSnapshot = {
  version: number
  preservedAt: string
  modules: ArchiveModule[]
}

/** 旧档取阅 / 恢复写入两项可用性开关，供应急演练与试验控制。 */
export type ArchiveFlags = {
  /** 旧档内容是否可正常取阅。 */
  archiveReadable: boolean
  /** 承包商记录恢复写入现行台账是否可用。 */
  restoreWritable: boolean
}

/** 班组交接原单与旧档登记编号的绑定关系，独立于交接台账字段保存。 */
export type TurnoverArchiveLink = {
  turnoverId: number
  archiveNo: string
  boundAt: string
}

/** 核对结论。ok 为 false 时 reason 给出不能作为证据的原因。 */
export type VerifyResult = {
  ok: boolean
  reason?: string
  record?: ArchiveRecord
  originalStatus?: string
}

/** 交接台账行上落账的核档结果字段前缀，避免与现行字段冲突，也不进入导出列。 */
export const ARCHIVE_FIELD_PREFIX = '核档'

export const TURN_OVER_ARCHIVE_FIELDS = {
  archiveNo: `${ARCHIVE_FIELD_PREFIX}登记编号`,
  originalStatus: `${ARCHIVE_FIELD_PREFIX}原状态`,
  verifyResult: `${ARCHIVE_FIELD_PREFIX}结果`,
  verifiedAt: `${ARCHIVE_FIELD_PREFIX}时间`,
  restoreState: `承包商恢复状态`,
  reason: `${ARCHIVE_FIELD_PREFIX}原因`,
} as const

export const VERIFY_STATE = {
  verified: '已核对',
  unverified: '未核对',
} as const

export const RESTORE_STATE = {
  restored: '已恢复',
  blocked: '待恢复写入',
  pending: '未恢复',
} as const
