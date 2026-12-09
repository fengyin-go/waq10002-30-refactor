import type { ArchiveSnapshot } from '@/domain/archive/types'
import type { EntryRow } from '@/data/types'

/**
 * 合成试验旧档：一次合成试验中在应急演练段截断的本机旧档。
 * 承包商日志段完整，SG-ARCH-410 为已确认的完整记载；
 * 应急演练段被截断、且直达应急演练会把原档换成样例数据。
 */
export function buildSyntheticSnapshot(): ArchiveSnapshot {
  const confirmed: EntryRow = {
    id: 410,
    status: '已确认',
    pending: false,
    abnormal: false,
    承包商名称: '顺通建设',
    工作内容: '三号阀室基础加固',
    施工日期: '2026-08-18',
    登记编号: 'SG-ARCH-410',
    负责人: '赵班',
    生效版本: 'V1',
    附注: '应急演练前的完整承包商日志',
  }
  const pending: EntryRow = {
    id: 411,
    status: '待确认',
    pending: true,
    abnormal: false,
    承包商名称: '顺通建设',
    工作内容: '北坡截水沟清理',
    施工日期: '2026-08-19',
    登记编号: 'SG-ARCH-411',
    负责人: '钱班',
    生效版本: 'V1',
    附注: '完整的待核承包商记录',
  }
  return {
    version: 1,
    preservedAt: '2026-09-01T08:00:00.000Z',
    modules: [
      {
        key: 'contractor',
        name: '承包商日志',
        truncated: false,
        sampleReplaced: false,
        records: [
          confirmed,
          pending,
          {
            id: 412,
            status: '草稿',
            pending: true,
            abnormal: false,
            承包商名称: '承包商日志样例X',
            工作内容: '直达应急演练落入的样例',
            施工日期: '2026-09-01',
            登记编号: 'SG-ARCH-SAMPLE',
            负责人: '样例',
            生效版本: '样例',
            附注: '样例记录不能充作旧档证据',
            sample: true,
          },
          {
            id: 413,
            status: '草稿',
            pending: true,
            abnormal: false,
            承包商名称: '',
            工作内容: '应急演练段截断的残缺记载',
            施工日期: '2026-09-02',
            登记编号: 'SG-ARCH-BROKEN',
            负责人: '',
            生效版本: '',
            附注: '截断段不能充作旧档证据',
            truncated: true,
          },
        ],
      },
      {
        // 应急演练段截断：整段不可作为证据。
        key: 'drill',
        name: '应急演练',
        truncated: true,
        sampleReplaced: true,
        records: [
          {
            id: 1,
            status: '草稿',
            pending: true,
            abnormal: false,
            演练主题: '应急演练样例1',
            参与班组: '甲班',
            演练日期: '2026-09-01',
            登记编号: 'DRIL-SAMPLE-1',
            负责人: '样例',
            生效版本: '样例',
            附注: '直达应急演练后落入的样例数据',
            sample: true,
          },
          {
            id: 2,
            status: '草稿',
            pending: true,
            abnormal: false,
            演练主题: '',
            参与班组: '乙班',
            演练日期: '2026-09-02',
            登记编号: 'DRIL-BROKEN-2',
            负责人: '',
            生效版本: '',
            附注: '截断段里的残缺记载',
            truncated: true,
          },
        ],
      },
    ],
  }
}
