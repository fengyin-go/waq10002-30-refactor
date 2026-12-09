import { beforeEach, describe, expect, it } from 'vitest'

import {
  bindTurnoverArchive,
  confirmTurnoverWithArchive,
  getTurnoverArchiveInfo,
  restoreContractorRecord,
  setArchiveReadable,
  setRestoreWritable,
  verifyContractorArchive,
} from '@/domain/archive'
import { verifyArchiveRecord } from '@/domain/archive/verification'
import {
  ARCHIVE_STORAGE_KEYS,
  clearArchiveStorage,
  saveSnapshot,
} from '@/domain/archive/archive-store'
import { createEntry, exportEntries, listEntries, runAction } from '@/api/local-service'
import { MODULES } from '@/data/modules'
import { resetRows, listRows, saveRows, storageKey } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

import { buildSyntheticSnapshot } from './archive-snapshot'

// Node 环境下给档案持久层一个内存 localStorage。
class MemoryStorage {
  private map = new Map<string, string>()
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null
  }
  setItem(key: string, value: string) {
    this.map.set(key, value)
  }
  removeItem(key: string) {
    this.map.delete(key)
  }
  clear() {
    this.map.clear()
  }
}

beforeEach(() => {
  globalThis.localStorage = new MemoryStorage() as unknown as Storage
  clearArchiveStorage()
  saveSnapshot(buildSyntheticSnapshot())
  MODULES.forEach((m) => resetRows(m.key))
  setArchiveReadable(true)
  setRestoreWritable(true)
})

describe('档案完整性核对', () => {
  it('完整的 SG-ARCH-410 按原登记编号核对通过并带回原确认状态', () => {
    const result = verifyContractorArchive('SG-ARCH-410')
    expect(result.ok).toBe(true)
    expect(result.originalStatus).toBe('已确认')
  })

  it('完整的待核承包商记录 SG-ARCH-411 也可按原登记编号核对', () => {
    const result = verifyContractorArchive('SG-ARCH-411')
    expect(result.ok).toBe(true)
    expect(result.originalStatus).toBe('待确认')
  })

  it('旧档无法取阅时拒绝核对', () => {
    setArchiveReadable(false)
    const result = verifyContractorArchive('SG-ARCH-410')
    expect(result.ok).toBe(false)
    expect(result.reason).toContain('无法取阅')
  })

  it('应急演练截断段不能充作旧档证据', () => {
    const result = verifyArchiveRecord(buildSyntheticSnapshot(), { archiveReadable: true, restoreWritable: true }, 'drill', 'DRIL-BROKEN-2')
    expect(result.ok).toBe(false)
    expect(result.reason).toContain('截断')
  })

  it('样例记录不能充作旧档证据（整段样例替换）', () => {
    const result = verifyArchiveRecord(buildSyntheticSnapshot(), { archiveReadable: true, restoreWritable: true }, 'drill', 'DRIL-SAMPLE-1')
    expect(result.ok).toBe(false)
    expect(result.reason).toContain('样例')
  })

  it('查不到的登记编号不能核对', () => {
    expect(verifyContractorArchive('SG-ARCH-999').ok).toBe(false)
  })

  it('承包商模块内的样例记载逐条拦截', () => {
    const result = verifyContractorArchive('SG-ARCH-SAMPLE')
    expect(result.ok).toBe(false)
    expect(result.reason).toContain('样例')
  })

  it('承包商模块内的截断残缺记载逐条拦截', () => {
    const result = verifyContractorArchive('SG-ARCH-BROKEN')
    expect(result.ok).toBe(false)
    expect(result.reason).toContain('截断')
  })
})

describe('承包商记录恢复', () => {
  it('核对通过的旧档按原记载恢复进现行承包商台账', () => {
    const before = listRows('contractor')
    expect(before.some((r) => r['登记编号'] === 'SG-ARCH-410')).toBe(false)
    const result = restoreContractorRecord('SG-ARCH-410')
    expect(result.ok).toBe(true)
    const after = listRows('contractor')
    const restored = after.find((r) => r['登记编号'] === 'SG-ARCH-410')
    expect(restored).toBeDefined()
    expect(restored?.status).toBe('已确认')
    expect(restored?.pending).toBe(false)
  })

  it('重复恢复同一登记编号只生效一次', () => {
    restoreContractorRecord('SG-ARCH-410')
    const countAfterFirst = listRows('contractor').filter((r) => r['登记编号'] === 'SG-ARCH-410').length
    const second = restoreContractorRecord('SG-ARCH-410')
    const countAfterSecond = listRows('contractor').filter((r) => r['登记编号'] === 'SG-ARCH-410').length
    expect(second.ok).toBe(true)
    expect(countAfterFirst).toBe(1)
    expect(countAfterSecond).toBe(1)
  })

  it('恢复写入不可用时明确失败且不产生半写', () => {
    setRestoreWritable(false)
    const result = restoreContractorRecord('SG-ARCH-410')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('写入暂不可用')
    expect(listRows('contractor').some((r) => r['登记编号'] === 'SG-ARCH-410')).toBe(false)
  })

  it('未核对通过的原档记录不会混入现行承包商清单', () => {
    setArchiveReadable(false)
    const result = restoreContractorArchiveBlocked()
    expect(result.ok).toBe(false)
    expect(listRows('contractor').every((r) => !String(r['登记编号']).startsWith('SG-ARCH-'))).toBe(true)
  })
})

function restoreContractorArchiveBlocked() {
  return restoreContractorRecord('SG-ARCH-410')
}

describe('班组交接核对与确认', () => {
  function seedTurnover(): EntryRow {
    const rows = listRows('turnover')
    const row: EntryRow = {
      id: Math.max(0, ...rows.map((r) => Number(r.id))) + 1,
      status: '待确认',
      pending: true,
      abnormal: false,
      交班人员: '甲班',
      接班人员: '乙班',
      交接地点: '北岭站',
      登记编号: 'JJ-ARCH-410',
      负责人: '接班人',
      生效版本: 'V1',
      附注: '核对 SG-ARCH-410 的交接原单',
    }
    saveRows('turnover', [...rows, row])
    return row
  }

  it('交接能成立时核对结果落班组交接台账，重开原单可查旧档编号与原确认状态', () => {
    const row = seedTurnover()
    bindTurnoverArchive(row.id, 'SG-ARCH-410')
    const result = confirmTurnoverWithArchive(row.id)
    expect(result.ok).toBe(true)
    const info = getTurnoverArchiveInfo(row.id)
    expect(info?.status).toBe('已确认')
    expect(info?.archiveNo).toBe('SG-ARCH-410')
    expect(info?.originalStatus).toBe('已确认')
    expect(info?.verifyResult).toBe('已核对')
    expect(info?.restoreState).toBe('已恢复')
    // 承包商台账同步恢复
    expect(listRows('contractor').some((r) => r['登记编号'] === 'SG-ARCH-410')).toBe(true)
  })

  it('恢复写入失败时交接未办成，原单仍待确认并记录原因，可从原单续做', () => {
    const row = seedTurnover()
    bindTurnoverArchive(row.id, 'SG-ARCH-410')
    setRestoreWritable(false)
    const blocked = confirmTurnoverWithArchive(row.id)
    expect(blocked.ok).toBe(false)
    const infoBlocked = getTurnoverArchiveInfo(row.id)
    expect(infoBlocked?.status).toBe('待确认')
    expect(infoBlocked?.verifyResult).toBe('已核对')
    expect(infoBlocked?.restoreState).toBe('待恢复写入')
    expect(infoBlocked?.reason).toContain('写入暂不可用')

    // 恢复可写后沿原单续做：交接成立，且承包商只写入一次
    setRestoreWritable(true)
    const resumed = confirmTurnoverWithArchive(row.id)
    expect(resumed.ok).toBe(true)
    const infoDone = getTurnoverArchiveInfo(row.id)
    expect(infoDone?.status).toBe('已确认')
    expect(infoDone?.restoreState).toBe('已恢复')
    expect(listRows('contractor').filter((r) => r['登记编号'] === 'SG-ARCH-410')).toHaveLength(1)
  })

  it('恢复可写后重复交接只生效一次', () => {
    const row = seedTurnover()
    bindTurnoverArchive(row.id, 'SG-ARCH-410')
    confirmTurnoverWithArchive(row.id)
    const again = confirmTurnoverWithArchive(row.id)
    expect(again.ok).toBe(true)
    expect(again.message).toContain('只生效一次')
    expect(listRows('contractor').filter((r) => r['登记编号'] === 'SG-ARCH-410')).toHaveLength(1)
  })

  it('核对到样例/截断证据时交接保持待确认并写明原因', () => {
    const row = seedTurnover()
    bindTurnoverArchive(row.id, 'SG-ARCH-SAMPLE')
    const result = confirmTurnoverWithArchive(row.id)
    expect(result.ok).toBe(false)
    const info = getTurnoverArchiveInfo(row.id)
    expect(info?.status).toBe('待确认')
    expect(info?.reason).toContain('样例')
    expect(listRows('contractor').some((r) => String(r['登记编号']).startsWith('SG-ARCH'))).toBe(false)
  })

  it('旧档无法取阅时交接不能凭旧档办成', () => {
    const row = seedTurnover()
    bindTurnoverArchive(row.id, 'SG-ARCH-410')
    setArchiveReadable(false)
    const result = confirmTurnoverWithArchive(row.id)
    expect(result.ok).toBe(false)
    expect(result.message).toContain('无法取阅')
    expect(getTurnoverArchiveInfo(row.id)?.status).toBe('待确认')
  })

  it('不引用旧档的常规交接走普通确认照常成立，档案台账保持空白', () => {
    const row = seedTurnover()
    // 走现行台账的普通「确认记录」动作，不经过档案门面。
    const result = runAction('turnover', row.id, '确认记录')
    expect(result.ok).toBe(true)
    expect(getTurnoverArchiveInfo(row.id)?.archiveNo).toBe('')
    const saved = listRows('turnover').find((r) => Number(r.id) === row.id)
    expect(saved?.status).toBe('已确认')
  })
})

describe('现行台账原有行为保持不变', () => {
  it('承包商登记编号沿用 max(id)+1，恢复旧档不打乱原编号', () => {
    const beforeMax = Math.max(0, ...listRows('contractor').map((r) => Number(r.id)))
    const created = createEntry('contractor', {
      承包商名称: '新队',
      工作内容: '测试',
      施工日期: '2026-12-09',
    })
    expect(created.ok).toBe(true)
    const newRow = listRows('contractor').find((r) => Number(r.id) === beforeMax + 1)
    expect(newRow).toBeDefined()
    // 恢复旧档在其后续编号，不覆盖任何既有 id。
    restoreContractorRecord('SG-ARCH-410')
    const ids = listRows('contractor').map((r) => Number(r.id))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('检索/筛选仍只作用于现行台账，未核对旧档不被检索到', () => {
    const result = listEntries('contractor', { 登记编号: 'SG-ARCH' })
    expect(result.items.length).toBe(0)
  })

  it('普通确认、登记与导出走原路径，导出不含核档内部字段', () => {
    const row = listRows('contractor').find((r) => r.status === '待确认')!
    const confirmed = runAction('contractor', Number(row.id), '确认记录')
    expect(confirmed.ok).toBe(true)
    const exported = exportEntries('contractor')
    expect(exported.filename).toBe('contractor.csv')
    expect(exported.content).not.toContain('核档')
    expect(exported.content).not.toContain('SG-ARCH')
  })
})

describe('档案与现行台账存储隔离', () => {
  it('旧档保存在独立 localStorage 键，不进入现行台账存储', () => {
    expect(globalThis.localStorage.getItem(ARCHIVE_STORAGE_KEYS.snapshot)).not.toBeNull()
    const ledgerRaw = globalThis.localStorage.getItem(storageKey())
    expect(ledgerRaw === null || !ledgerRaw.includes('SG-ARCH-410')).toBe(true)
    // 恢复后旧档才按原登记编号进入现行承包商台账，且来源仍是独立保全件
    restoreContractorRecord('SG-ARCH-410')
    const after = globalThis.localStorage.getItem(storageKey()) ?? ''
    expect(after.includes('SG-ARCH-410')).toBe(true)
    const snapshotRaw = globalThis.localStorage.getItem(ARCHIVE_STORAGE_KEYS.snapshot) ?? ''
    expect(snapshotRaw.includes('SG-ARCH-410')).toBe(true)
  })
})
