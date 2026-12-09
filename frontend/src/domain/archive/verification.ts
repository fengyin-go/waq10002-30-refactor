import type { ArchiveFlags, ArchiveSnapshot, VerifyResult } from './types'

/**
 * 旧档完整性核对（纯函数，不触碰现行台账）。
 *
 * 证据规则：
 *  1. 旧档暂时无法取阅时，任何记载都不能核对；
 *  2. 应急演练段被截断的模块，整段都不可作为证据；
 *  3. 直达应急演练被样例数据替换的模块，样例记载不能充作旧档证据；
 *  4. 残缺（截断）记载、样例记载逐条拦截；
 *  5. 只有完整且与原登记编号一致的记载才能核对通过，并带回原确认状态。
 */
export function verifyArchiveRecord(
  snapshot: ArchiveSnapshot | null,
  flags: ArchiveFlags,
  moduleKey: string,
  archiveNo: string,
): VerifyResult {
  if (!flags.archiveReadable) {
    return { ok: false, reason: '旧档内容暂时无法取阅，暂不能核对旧档' }
  }
  if (!snapshot) {
    return { ok: false, reason: '未保全过旧档，无档可核' }
  }
  const module = snapshot.modules.find((item) => item.key === moduleKey)
  if (!module) {
    return { ok: false, reason: `保全旧档中没有「${moduleKey}」模块的原档` }
  }
  const record = module.records.find((item) => String(item['登记编号']) === archiveNo)
  if (!record) {
    return { ok: false, reason: `旧档中查不到登记编号「${archiveNo}」的原记载` }
  }
  // 逐条拦截优先：直达应急演练落入的样例记载要明确报样例，截断段里的残缺记载报截断。
  if (record.sample) {
    return { ok: false, reason: '该记载为样例数据，样例记录不能充作旧档证据' }
  }
  if (record.truncated) {
    return { ok: false, reason: '该记载在应急演练段截断，截断段不能充作旧档证据' }
  }
  // 应急演练段截断：该段其余记载同样不可作为证据。
  if (module.truncated) {
    return { ok: false, reason: '该模块旧档在应急演练段被截断，截断段不能充作旧档证据' }
  }
  // 直达应急演练会把原档换成样例数据：样例模块整体不可作为证据。
  if (module.sampleReplaced) {
    return { ok: false, reason: '该模块原档已被样例数据替换，样例记录不能充作旧档证据' }
  }
  return {
    ok: true,
    record,
    originalStatus: String(record.status),
  }
}
