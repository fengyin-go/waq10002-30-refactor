/**
 * 生产构建 + Chromium 空缓存端到端试验。
 *
 * 第一阶段（每轮独立空缓存，每页各 3 轮）：
 *   旧档暂时无法取阅，各做一笔「不引用旧档的普通确认」；
 *   统计从开始导航到完成确认期间同源 JavaScript 解码字节数，预算 ≤ 152000 字节；
 *   重开原单仍可查到确认结果。
 * 第二阶段（恢复取阅后的档案链路）：
 *   首次核档脚本只在打开核对旧档面板之后才出现；
 *   受损旧档/截断段/样例记录不能充作证据；恢复写入失败可续做且只生效一次；
 *   不引用旧档的常规交接照常确认。
 */
import assert from 'node:assert/strict'

import { closeBrowser, launchChromium, newPage } from './cdp-client.mjs'
import {
  clickSelector,
  createEntryViaUi,
  evalJs,
  hasScript,
  rowStatus,
  scriptRequests,
  textOf,
  typeInto,
  waitForGone,
  waitForSelector,
} from './dom-helpers.mjs'
import { clearLedger, readLedger, readLinks, seedArchive, setFlags } from './scenario.mjs'
import { startPreview } from './server.mjs'

const JS_BUDGET = 152000
const TRIALS_PER_PAGE = 3
const results = []
function record(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}

async function setArchiveNo(client, value) {
  await typeInto(client, '[data-testid="archive-no-input"]', value)
}

async function navigateFresh(client, url) {
  client.events.length = 0
  await client.send('Page.navigate', { url })
  await client.waitForEvent('Page.loadEventFired')
  await waitForSelector(client, '.data-table')
  // 导航会先清空事件，这里返回清空后的起点，作为该页网络流量统计的窗口起点。
  return 0
}

async function normalConfirmTrial(base, moduleKey, fields, round) {
  // 每轮独立试验：全新浏览器 + 全新临时用户目录，磁盘缓存为空。
  const browser = await launchChromium()
  const { client } = await newPage(browser)
  try {
    // 空缓存新上下文：先播种单独保全的合成旧档，但令其无法取阅。
    await navigateFresh(client, `${base}/`)
    await seedArchive(client, { readable: false, restorable: true })
    await clearLedger(client)

    // 从开始导航计时/计流量到完成一次不引用旧档的普通确认。
    const startEvents = await navigateFresh(client, `${base}/${moduleKey}`)
    const rowId = await createEntryViaUi(client, fields)
    await clickSelector(client, `[data-testid="action-${rowId}-确认记录"]`)
    await waitForSelector(client, `[data-testid="row-${rowId}"][data-status="已确认"]`)

    const origin = new URL(base).origin
    const scripts = await scriptRequests(client, origin, startEvents)
    const decodedTotal = scripts.reduce((sum, item) => sum + item.decoded, 0)
    const archiveLoadedEarly = hasScript(scripts, '/assets/ArchivePanel')
    record(
      `${moduleKey} 第${round}轮：普通确认同源 JS 解码字节 ≤ ${JS_BUDGET}`,
      decodedTotal <= JS_BUDGET,
      `合计 ${decodedTotal} 字节（${scripts.map((s) => `${s.url.split('/').pop()}=${s.decoded}`).join(', ')}）`,
    )
    record(`${moduleKey} 第${round}轮：普通确认期间未加载核档专用脚本`, !archiveLoadedEarly)

    // 重新打开仍可查到确认结果（模拟重开浏览器：再次导航，localStorage 持久化）。
    await navigateFresh(client, `${base}/${moduleKey}`)
    const statusAfterReopen = await rowStatus(client, rowId)
    record(`${moduleKey} 第${round}轮：重开后原单仍为已确认`, statusAfterReopen === '已确认', `状态=${statusAfterReopen}`)

    // 未核对的旧档记录没有混入现行清单。
    const ledger = await readLedger(client, moduleKey)
    const leaked = ledger.some((row) => String(row['登记编号']).startsWith('SG-ARCH-'))
    record(`${moduleKey} 第${round}轮：未核对原档记录未混入现行清单`, !leaked)
    return decodedTotal
  } finally {
    client.close()
    await closeBrowser(browser)
  }
}

async function archiveFlowTrial(base) {
  const browser = await launchChromium()
  const { client } = await newPage(browser)
  let message = ''
  try {
    await navigateFresh(client, `${base}/`)
    await seedArchive(client, { readable: true, restorable: true })
    await clearLedger(client)

    // 先在承包商日志登记一笔现行记录，确认现行台账正常保存。
    await navigateFresh(client, `${base}/contractor`)
    const contractorId = await createEntryViaUi(client, {
      承包商名称: '本机施工队',
      工作内容: '日常巡检配合',
      施工日期: '2026-12-09',
    })
    await clickSelector(client, `[data-testid="action-${contractorId}-确认记录"]`)
    await waitForSelector(client, `[data-testid="row-${contractorId}"][data-status="已确认"]`)
    record('承包商日志：确认一笔现行记录后现行台账正常保存', (await rowStatus(client, contractorId)) === '已确认')

    // 打开核档面板前，网络记录里不应出现 archive chunk。
    const beforePanel = await scriptRequests(client, new URL(base).origin, 0)
    record('承包商日志：打开核档面板前核档专用脚本未出现', !hasScript(beforePanel, '/assets/ArchivePanel'))

    // 打开核对旧档：核档专用脚本此时才首次出现。
    const marker = client.events.length
    await clickSelector(client, `[data-testid="archive-${contractorId}"]`)
    await waitForSelector(client, '[data-testid="archive-modal"]')
    const panelRequests = await scriptRequests(client, new URL(base).origin, marker)
    record('承包商日志：打开核对旧档后核档专用脚本首次出现', hasScript(panelRequests, '/assets/ArchivePanel'))

    // 完整待核/已确认旧档按原登记编号核对通过。
    await setArchiveNo(client, 'SG-ARCH-410')
    await clickSelector(client, '[data-testid="archive-verify"]')
    const verifyMessage = await textOf(client, '[data-testid="archive-message"]')
    record('承包商日志：SG-ARCH-410 按原登记编号核对通过并显示原已确认状态', verifyMessage.includes('核对通过') && verifyMessage.includes('已确认'), verifyMessage)

    // 样例与截断记载不能充作证据。
    for (const [no, keyword] of [['SG-ARCH-SAMPLE', '样例'], ['SG-ARCH-BROKEN', '截断']]) {
      await setArchiveNo(client, no)
      await clickSelector(client, '[data-testid="archive-verify"]')
      const message = await textOf(client, '[data-testid="archive-message"]')
      record(`承包商日志：${no} 被拦截且提示${keyword}`, message.includes(keyword), message)
    }

    // 承包商页只做核对与证据拦截，不在这里恢复：恢复写入的暂不可用/续做场景留给交接原单。
    // 面板上的写入开关关闭时，恢复按钮明确失败且不产生半写。
    await setArchiveNo(client, 'SG-ARCH-411')
    await clickSelector(client, '[data-testid="flag-restore-writable"]')
    await clickSelector(client, '[data-testid="archive-restore"]')
    let gateMessage = await textOf(client, '[data-testid="archive-message"]')
    record('承包商日志：恢复写入关闭时恢复按钮明确失败', gateMessage.includes('写入暂不可用'), gateMessage)
    record(
      '承包商日志：写入关闭时无半写，旧档未进入现行清单',
      !(await readLedger(client, 'contractor')).some((row) => row['登记编号'] === 'SG-ARCH-411'),
    )
    // 恢复开关并关闭面板，后续交接场景从可写状态开始，再由交接步骤自行演练关闭。
    await clickSelector(client, '[data-testid="flag-restore-writable"]')
    await clickSelector(client, '[data-testid="archive-close"]')
    let contractorLedger = await readLedger(client, 'contractor')
    record(
      '承包商日志：仅核对未恢复时，旧档记录不会混入现行承包商清单',
      !contractorLedger.some((row) => String(row['登记编号']).startsWith('SG-ARCH-')),
    )

    // 班组交接原单 JJ-ARCH-410：先登记，再绑定并核对 SG-ARCH-410。
    await navigateFresh(client, `${base}/turnover`)
    const turnoverId = await createEntryViaUi(client, {
      交班人员: '甲班',
      接班人员: '乙班',
      交接地点: '北岭站',
      登记编号: 'JJ-ARCH-410',
    })
    const turnoverMarker = client.events.length
    await clickSelector(client, `[data-testid="archive-${turnoverId}"]`)
    await waitForSelector(client, '[data-testid="archive-modal"]')
    const turnoverPanelRequests = await scriptRequests(client, new URL(base).origin, turnoverMarker)
    // 同一页面会话内 chunk 已缓存，这里断言打开动作本身不会再提前拉取其他核档脚本。
    record(
      '班组交接：核档面板按需打开，打开动作后只出现核档相关脚本',
      turnoverPanelRequests.every((item) => item.url.includes('/assets/ArchivePanel') || item.url.includes('/assets/app')),
    )
    await setArchiveNo(client, 'SG-ARCH-410')
    await clickSelector(client, '[data-testid="archive-bind"]')
    record('班组交接：原单绑定 SG-ARCH-410', (await textOf(client, '[data-testid="archive-message"]')).includes('已绑定'))
    const links = await readLinks(client)
    record('班组交接：绑定关系独立保存并指向该原单', links.some((link) => link.turnoverId === turnoverId && link.archiveNo === 'SG-ARCH-410'))

    // 模拟恢复承包商记录的写入暂不可用：交接应保持未确认（原单状态不被推进到已确认）并写明原因。
    await setFlags(client, { archiveReadable: true, restoreWritable: false })
    const statusBeforeBlock = await rowStatus(client, turnoverId)
    await clickSelector(client, '[data-testid="archive-confirm"]')
    message = await textOf(client, '[data-testid="archive-message"]')
    record('班组交接：写入不可用时交接未办成且提示等待恢复', message.includes('交接未办成') && message.includes('写入暂不可用'), message)
    await clickSelector(client, '[data-testid="archive-close"]')
    await waitForGone(client, '[data-testid="archive-modal"]')
    await waitForSelector(client, `[data-testid="row-${turnoverId}"]`)
    const statusAfterBlock = await rowStatus(client, turnoverId)
    record(
      '班组交接：原单未被推进到已确认，接班人可续做',
      statusAfterBlock !== '已确认' && statusAfterBlock === statusBeforeBlock,
      `阻断前=${statusBeforeBlock}，阻断后=${statusAfterBlock}`,
    )

    // 重开原单能查到旧档登记编号、原确认状态与原因。
    await navigateFresh(client, `${base}/turnover`)
    await clickSelector(client, `[data-testid="archive-${turnoverId}"]`)
    await waitForSelector(client, '[data-testid="archive-modal"]')
    const infoText = await textOf(client, '[data-testid="archive-info"]')
    record(
      '班组交接：重开原单可查旧档登记编号、原确认状态与待恢复原因',
      infoText.includes('SG-ARCH-410') && infoText.includes('已确认') && infoText.includes('写入暂不可用'),
      infoText.replace(/\s+/g, ' '),
    )

    // 恢复可写后沿原单续做：交接成立，承包商只写入一次（前面已恢复过）。
    await setFlags(client, { archiveReadable: true, restoreWritable: true })
    await clickSelector(client, '[data-testid="archive-confirm"]')
    message = await textOf(client, '[data-testid="archive-message"]')
    record('班组交接：恢复可写后沿原单续做交接成立', message.includes('交接已凭核对过的旧档'), message)
    await clickSelector(client, '[data-testid="archive-close"]')
    record('班组交接：原单转为已确认', (await rowStatus(client, turnoverId)) === '已确认')
    const turnoverLedger = await readLedger(client, 'turnover')
    const saved = turnoverLedger.find((row) => Number(row.id) === turnoverId)
    record(
      '班组交接：实际采用的核对结果落到交接台账',
      saved?.['核档登记编号'] === 'SG-ARCH-410' && saved?.['核档原状态'] === '已确认' && saved?.['核档结果'] === '已核对',
    )

    // 重复交接只生效一次。
    await clickSelector(client, `[data-testid="archive-${turnoverId}"]`)
    await waitForSelector(client, '[data-testid="archive-modal"]')
    await clickSelector(client, '[data-testid="archive-confirm"]')
    message = await textOf(client, '[data-testid="archive-message"]')
    record('班组交接：恢复可写后重复交接只生效一次', message.includes('只生效一次'), message)
    const contractorCount = (await readLedger(client, 'contractor')).filter((row) => row['登记编号'] === 'SG-ARCH-410').length
    record('班组交接：承包商记录未被重复写入', contractorCount === 1, `实际 ${contractorCount} 条`)
    await clickSelector(client, '[data-testid="archive-close"]')

    // 回到承包商日志：恢复写入已由交接完成，面板恢复按钮走幂等路径并保持原已确认状态。
    await navigateFresh(client, `${base}/contractor`)
    const restoredVisible = await evalJs(
      client,
      `Array.from(document.querySelectorAll('.data-table tbody tr')).some((tr) => tr.textContent.includes('SG-ARCH-410'))`,
    )
    record('承包商日志：恢复后的旧档按原登记编号出现在现行清单', restoredVisible === true)
    const restoredRow = (await readLedger(client, 'contractor')).find((row) => row['登记编号'] === 'SG-ARCH-410')
    record('承包商日志：恢复记录保持原已确认状态', restoredRow?.status === '已确认' && restoredRow?.pending === false)
    const anyContractorRowId = await evalJs(client, `document.querySelector('.data-table tbody tr[data-testid]').dataset.testid.replace('row-', '')`)
    await clickSelector(client, `[data-testid="archive-${anyContractorRowId}"]`)
    await waitForSelector(client, '[data-testid="archive-modal"]')
    await setArchiveNo(client, 'SG-ARCH-410')
    await clickSelector(client, '[data-testid="archive-restore"]')
    message = await textOf(client, '[data-testid="archive-message"]')
    record('承包商日志：面板重复恢复同一旧档只生效一次', message.includes('只生效一次'), message)
    await clickSelector(client, '[data-testid="archive-close"]')

    // 另一笔不引用旧档的常规交接照常确认。
    await navigateFresh(client, `${base}/turnover`)
    const regularId = await createEntryViaUi(client, {
      交班人员: '丙班',
      接班人员: '丁班',
      交接地点: '东谷站',
      登记编号: 'JJ-REGULAR-1',
    })
    await clickSelector(client, `[data-testid="action-${regularId}-确认记录"]`)
    await waitForSelector(client, `[data-testid="row-${regularId}"][data-status="已确认"]`)
    const regular = (await readLedger(client, 'turnover')).find((row) => Number(row.id) === regularId)
    record('班组交接：不引用旧档的常规交接照常确认且无核档落账', regular?.status === '已确认' && !regular?.['核档登记编号'])

    // 旧档无法取阅时，核档确认被拒绝而普通确认仍可用。
    await setFlags(client, { archiveReadable: false, restoreWritable: true })
    const blockedId = await createEntryViaUi(client, {
      交班人员: '戊班',
      接班人员: '己班',
      交接地点: '西坡站',
      登记编号: 'JJ-BLOCKED-1',
    })
    await clickSelector(client, `[data-testid="archive-${blockedId}"]`)
    await waitForSelector(client, '[data-testid="archive-modal"]')
    await setArchiveNo(client, 'SG-ARCH-410')
    await clickSelector(client, '[data-testid="archive-bind"]')
    await clickSelector(client, '[data-testid="archive-confirm"]')
    message = await textOf(client, '[data-testid="archive-message"]')
    record('班组交接：旧档无法取阅时不能凭旧档办成', message.includes('无法取阅'), message)
    await clickSelector(client, '[data-testid="archive-close"]')
    await clickSelector(client, `[data-testid="action-${blockedId}-确认记录"]`)
    await waitForSelector(client, `[data-testid="row-${blockedId}"][data-status="已确认"]`)
    record('班组交接：旧档不可取阅时普通确认仍可办成', (await rowStatus(client, blockedId)) === '已确认')
  } finally {
    client.close()
    await closeBrowser(browser)
  }
}

async function main() {
  const preview = await startPreview()
  try {
    // 第一阶段：每页 3 轮独立空缓存试验。
    const byteRuns = { contractor: [], turnover: [] }
    for (let round = 1; round <= TRIALS_PER_PAGE; round += 1) {
      byteRuns.contractor.push(
        await normalConfirmTrial(preview.base, 'contractor', {
          承包商名称: `试验承包商${round}`,
          工作内容: '不引用旧档的普通确认',
          施工日期: '2026-12-09',
        }, round),
      )
    }
    for (let round = 1; round <= TRIALS_PER_PAGE; round += 1) {
      byteRuns.turnover.push(
        await normalConfirmTrial(preview.base, 'turnover', {
          交班人员: `交班${round}`,
          接班人员: `接班${round}`,
          交接地点: '北岭站',
        }, round),
      )
    }
    console.log('\n字节预算汇总：', JSON.stringify(byteRuns))

    // 第二阶段：恢复取阅后的完整档案链路。
    await archiveFlowTrial(preview.base)
  } finally {
    preview.stop()
  }

  const failed = results.filter((item) => !item.ok)
  console.log(`\n试验结论：${results.length - failed.length}/${results.length} 通过`)
  if (failed.length) {
    for (const item of failed) console.log(`失败项：${item.name} — ${item.detail}`)
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
