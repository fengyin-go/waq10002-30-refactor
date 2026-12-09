import { listRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow } from '@/data/types'

import {
  loadFlags,
  loadLinks,
  loadSnapshot,
  saveFlags,
  saveLinks,
} from './archive-store'
import type {
  ArchiveFlags,
  ArchiveRecord,
  ArchiveSnapshot,
  TurnoverArchiveLink,
} from './types'
import { RESTORE_STATE, TURN_OVER_ARCHIVE_FIELDS, VERIFY_STATE } from './types'
import { verifyArchiveRecord } from './verification'

/**
 * 档案保全与旧档恢复门面：承包商日志与班组交接共用。
 * 现行台账仍由 local-store 独立保存，这里只在显式恢复/核档成交时追加写入，
 * 编号沿用现行台账的 max(id)+1，原检索、登记、普通确认与导出路径不受影响。
 */

export const CONTRACTOR_MODULE = 'contractor'
export const TURNOVER_MODULE = 'turnover'

const RESTORE_BLOCKED_MESSAGE = '恢复承包商记录到现行台账的写入暂不可用'

function nowText(): string {
  return new Date().toISOString()
}

export function getSnapshot(): ArchiveSnapshot | null {
  return loadSnapshot()
}

export function getFlags(): ArchiveFlags {
  return loadFlags()
}

export function setArchiveReadable(readable: boolean): ArchiveFlags {
  const next = { ...loadFlags(), archiveReadable: readable }
  saveFlags(next)
  return next
}

export function setRestoreWritable(writable: boolean): ArchiveFlags {
  const next = { ...loadFlags(), restoreWritable: writable }
  saveFlags(next)
  return next
}

export function findLink(turnoverId: number): TurnoverArchiveLink | undefined {
  return loadLinks().find((link) => link.turnoverId === turnoverId)
}

export function bindTurnoverArchive(turnoverId: number, archiveNo: string): ActionResult {
  const no = archiveNo.trim()
  if (!no) {
    return { ok: false, message: '请先填写要核对的旧档登记编号' }
  }
  const links = loadLinks().filter((link) => link.turnoverId !== turnoverId)
  links.push({ turnoverId, archiveNo: no, boundAt: nowText() })
  saveLinks(links)
  return { ok: true, message: `原单已绑定旧档登记编号「${no}」` }
}

/** 核对待核承包商旧档，只读，不写任何台账。 */
export function verifyContractorArchive(archiveNo: string) {
  return verifyArchiveRecord(loadSnapshot(), loadFlags(), CONTRACTOR_MODULE, archiveNo.trim())
}

function currentContractorRow(archiveNo: string): EntryRow | undefined {
  return listRows(CONTRACTOR_MODULE).find((row) => String(row['登记编号']) === archiveNo)
}

function toCurrentRow(record: ArchiveRecord, id: number): EntryRow {
  const { truncated: _truncated, sample: _sample, ...fields } = record
  return {
    ...fields,
    id,
    // 恢复的是原记载：原状态为已确认就继续按已确认落现行台账。
    pending: record.status !== '已确认',
    abnormal: false,
  }
}

/**
 * 把核对通过的承包商旧档恢复进现行台账。
 * 重复恢复同一登记编号只生效一次；恢复写入被演练关闭时明确返回失败，不做半写。
 */
export function restoreContractorRecord(archiveNo: string): ActionResult {
  const no = archiveNo.trim()
  const verify = verifyContractorArchive(no)
  if (!verify.ok || !verify.record) {
    return { ok: false, message: verify.reason ?? '旧档核对未通过，不能恢复' }
  }
  const rows = listRows(CONTRACTOR_MODULE)
  if (currentContractorRow(no)) {
    return { ok: true, message: `登记编号「${no}」已在现行承包商台账，恢复只生效一次` }
  }
  if (!loadFlags().restoreWritable) {
    return { ok: false, message: RESTORE_BLOCKED_MESSAGE }
  }
  const nextId = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  saveRows(CONTRACTOR_MODULE, [...rows, toCurrentRow(verify.record, nextId)])
  return { ok: true, message: `旧档「${no}」已按原记载恢复到现行承包商台账` }
}

function saveTurnoverArchiveFields(turnoverId: number, fields: Record<string, string>): EntryRow | null {
  const rows = listRows(TURNOVER_MODULE)
  const index = rows.findIndex((row) => Number(row.id) === turnoverId)
  if (index < 0) return null
  const next = [...rows]
  next[index] = { ...rows[index], ...fields }
  saveRows(TURNOVER_MODULE, next)
  return next[index]
}

/** 重开原单时查看落账的核档信息（旧档登记编号、原确认状态、原因等）。 */
export function getTurnoverArchiveInfo(turnoverId: number) {
  const row = listRows(TURNOVER_MODULE).find((item) => Number(item.id) === turnoverId)
  if (!row) return null
  const link = findLink(turnoverId)
  return {
    status: String(row.status),
    link: link ?? null,
    archiveNo: String(row[TURN_OVER_ARCHIVE_FIELDS.archiveNo] ?? link?.archiveNo ?? ''),
    originalStatus: String(row[TURN_OVER_ARCHIVE_FIELDS.originalStatus] ?? ''),
    verifyResult: String(row[TURN_OVER_ARCHIVE_FIELDS.verifyResult] ?? ''),
    verifiedAt: String(row[TURN_OVER_ARCHIVE_FIELDS.verifiedAt] ?? ''),
    restoreState: String(row[TURN_OVER_ARCHIVE_FIELDS.restoreState] ?? ''),
    reason: String(row[TURN_OVER_ARCHIVE_FIELDS.reason] ?? ''),
  }
}

/**
 * 接班员在班组交接原单上核对 SG 旧档后点确认记录。
 * 两项写入相互独立：
 *  - 班组交接台账的保存始终可用（核对结果先落账，可续做、可重开查询）；
 *  - 承包商记录恢复写入不可用时，交接保持未确认并写明原因，恢复可写后续做只生效一次。
 */
export function confirmTurnoverWithArchive(turnoverId: number): ActionResult {
  const link = findLink(turnoverId)
  if (!link) {
    return { ok: false, message: '原单尚未绑定旧档登记编号，请先核对旧档' }
  }
  const rows = listRows(TURNOVER_MODULE)
  const current = rows.find((row) => Number(row.id) === turnoverId)
  if (!current) {
    return { ok: false, message: `没有找到编号为 ${turnoverId} 的班组交接记录` }
  }
  // 恢复可写后重复交接只生效一次。
  if (
    current.status === '已确认' &&
    String(current[TURN_OVER_ARCHIVE_FIELDS.verifyResult]) === VERIFY_STATE.verified
  ) {
    return { ok: true, message: '该交接已凭核对过的旧档办成，重复交接只生效一次' }
  }

  const verify = verifyContractorArchive(link.archiveNo)
  if (!verify.ok || !verify.record) {
    // 核对未过：原单状态不被推进（保持创建时的未确认态），原因落账，接班人可从原单续做。
    saveTurnoverArchiveFields(turnoverId, {
      [TURN_OVER_ARCHIVE_FIELDS.archiveNo]: link.archiveNo,
      [TURN_OVER_ARCHIVE_FIELDS.verifyResult]: VERIFY_STATE.unverified,
      [TURN_OVER_ARCHIVE_FIELDS.restoreState]: RESTORE_STATE.pending,
      [TURN_OVER_ARCHIVE_FIELDS.reason]: verify.reason ?? '旧档核对未通过',
    })
    return { ok: false, message: verify.reason ?? '旧档核对未通过，交接未办成' }
  }

  const archiveNo = link.archiveNo
  let restoreState: string = RESTORE_STATE.restored
  let restoreReason = ''
  if (currentContractorRow(archiveNo)) {
    restoreState = RESTORE_STATE.restored
  } else if (!loadFlags().restoreWritable) {
    restoreState = RESTORE_STATE.blocked
    restoreReason = RESTORE_BLOCKED_MESSAGE
  } else {
    const restored = restoreContractorRecord(archiveNo)
    if (!restored.ok) {
      restoreState = RESTORE_STATE.blocked
      restoreReason = restored.message
    }
  }

  if (restoreState === RESTORE_STATE.blocked) {
    // 交接保存仍可用：核对结果先落账，原单保持未确认，写明要等承包商记录恢复。
    saveTurnoverArchiveFields(turnoverId, {
      [TURN_OVER_ARCHIVE_FIELDS.archiveNo]: archiveNo,
      [TURN_OVER_ARCHIVE_FIELDS.originalStatus]: verify.originalStatus ?? '',
      [TURN_OVER_ARCHIVE_FIELDS.verifyResult]: VERIFY_STATE.verified,
      [TURN_OVER_ARCHIVE_FIELDS.verifiedAt]: nowText(),
      [TURN_OVER_ARCHIVE_FIELDS.restoreState]: RESTORE_STATE.blocked,
      [TURN_OVER_ARCHIVE_FIELDS.reason]: restoreReason,
    })
    return {
      ok: false,
      message: `旧档「${archiveNo}」已核对（原状态「${verify.originalStatus}」），但${restoreReason}，交接未办成、原单保持未确认，恢复可写后可从原单续做`,
    }
  }

  // 交接能成立：实际采用的核对结果落到班组交接台账，状态转已确认。
  const index = rows.findIndex((row) => Number(row.id) === turnoverId)
  const next = [...rows]
  next[index] = {
    ...rows[index],
    status: '已确认',
    pending: false,
    [TURN_OVER_ARCHIVE_FIELDS.archiveNo]: archiveNo,
    [TURN_OVER_ARCHIVE_FIELDS.originalStatus]: verify.originalStatus ?? '',
    [TURN_OVER_ARCHIVE_FIELDS.verifyResult]: VERIFY_STATE.verified,
    [TURN_OVER_ARCHIVE_FIELDS.verifiedAt]: nowText(),
    [TURN_OVER_ARCHIVE_FIELDS.restoreState]: RESTORE_STATE.restored,
    [TURN_OVER_ARCHIVE_FIELDS.reason]: '',
  }
  saveRows(TURNOVER_MODULE, next)
  return {
    ok: true,
    message: `交接已凭核对过的旧档「${archiveNo}」办成（原状态「${verify.originalStatus}」），承包商记录已恢复`,
  }
}
