/** 合成旧档与试验开关的播种/读取，全部落在档案专用 localStorage 键上。 */

export const STORAGE_KEYS = {
  ledger: 'pipeline-patrol:entries',
  snapshot: 'pipeline-patrol:archive:snapshot',
  links: 'pipeline-patrol:archive:turnover-links',
  flags: 'pipeline-patrol:archive:flags',
}

/** 与 tests/archive-snapshot.ts 同构的合成旧档：应急演练段截断，承包商段完整。 */
export function syntheticSnapshot() {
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
          {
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
            附注: '应急演练前完整的承包商日志，原状态已确认',
          },
          {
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
          },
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
            附注: '直达应急演练后的样例数据',
            sample: true,
          },
        ],
      },
    ],
  }
}

export async function seedArchive(client, { readable = true, restorable = true } = {}) {
  const expression = `(() => {
    localStorage.setItem(${JSON.stringify(STORAGE_KEYS.snapshot)}, JSON.stringify(${JSON.stringify(syntheticSnapshot())}))
    localStorage.setItem(${JSON.stringify(STORAGE_KEYS.flags)}, JSON.stringify(${JSON.stringify({
      archiveReadable: readable,
      restoreWritable: restorable,
    })}))
    localStorage.removeItem(${JSON.stringify(STORAGE_KEYS.links)})
    return true
  })()`
  await client.send('Runtime.evaluate', { expression, returnByValue: true })
}

export async function setFlags(client, flags) {
  const expression = `localStorage.setItem(${JSON.stringify(STORAGE_KEYS.flags)}, JSON.stringify(${JSON.stringify(flags)}))`
  await client.send('Runtime.evaluate', { expression, returnByValue: true })
}

export async function readFlags(client) {
  const expression = `JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEYS.flags)}) || '{}')`
  const result = await client.send('Runtime.evaluate', { expression, returnByValue: true })
  return result.result.value
}

export async function readLedger(client, moduleKey) {
  const expression = `JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEYS.ledger)}) || '{}')['${moduleKey}'] || []`
  const result = await client.send('Runtime.evaluate', { expression, returnByValue: true })
  return result.result.value
}

export async function readLinks(client) {
  const expression = `JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEYS.links)}) || '[]')`
  const result = await client.send('Runtime.evaluate', { expression, returnByValue: true })
  return result.result.value
}

export async function clearLedger(client) {
  const expression = `localStorage.removeItem(${JSON.stringify(STORAGE_KEYS.ledger)})`
  await client.send('Runtime.evaluate', { expression, returnByValue: true })
}
