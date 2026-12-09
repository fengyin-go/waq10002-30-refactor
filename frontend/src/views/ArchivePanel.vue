<template>
  <div class="modal-backdrop" data-testid="archive-modal">
    <section class="modal archive-modal" role="dialog" aria-label="档案保全与旧档恢复">
      <header class="archive-head">
        <h3>档案保全与旧档恢复</h3>
        <button class="btn" type="button" data-testid="archive-close" @click="emit('close')">关闭</button>
      </header>

      <div class="archive-flag-row">
        <label class="archive-flag">
          <input
            v-model="flags.archiveReadable"
            type="checkbox"
            data-testid="flag-archive-readable"
            @change="patchFlag('archiveReadable')"
          />
          旧档可正常取阅
        </label>
        <label class="archive-flag">
          <input
            v-model="flags.restoreWritable"
            type="checkbox"
            data-testid="flag-restore-writable"
            @change="patchFlag('restoreWritable')"
          />
          承包商记录恢复写入可用
        </label>
      </div>

      <p v-if="moduleKey === 'turnover'" class="archive-bind">
        <label>
          旧档登记编号
          <input
            v-model="archiveNo"
            data-testid="archive-no-input"
            placeholder="如 SG-ARCH-410"
          />
        </label>
        <button class="btn" type="button" data-testid="archive-bind" @click="bindLink">
          绑定到本交接原单
        </button>
      </p>

      <p v-else class="archive-bind">
        <label>
          待核旧档登记编号
          <input
            v-model="archiveNo"
            data-testid="archive-no-input"
            placeholder="如 SG-ARCH-410"
          />
        </label>
      </p>

      <dl v-if="info" class="archive-info" data-testid="archive-info">
        <template v-if="info.archiveNo">
          <dt>旧档登记编号</dt><dd>{{ info.archiveNo }}</dd>
          <dt>原确认状态</dt><dd>{{ info.originalStatus || '—' }}</dd>
          <dt>核对结果</dt><dd>{{ info.verifyResult || '未核对' }}</dd>
          <dt>承包商恢复</dt><dd>{{ info.restoreState || '未恢复' }}</dd>
          <dt v-if="info.reason">原因</dt><dd v-if="info.reason" class="error-text">{{ info.reason }}</dd>
        </template>
        <template v-else>
          <dd class="archive-empty">本原单还没有核对过旧档</dd>
        </template>
      </dl>

      <div class="archive-actions">
        <button
          v-if="moduleKey === 'contractor'"
          class="btn primary"
          type="button"
          data-testid="archive-verify"
          @click="verifyOnly"
        >
          按原登记编号核对
        </button>
        <button
          class="btn"
          type="button"
          data-testid="archive-restore"
          @click="restore"
        >
          恢复承包商记录到现行台账
        </button>
        <button
          v-if="moduleKey === 'turnover'"
          class="btn primary"
          type="button"
          data-testid="archive-confirm"
          @click="confirmHandover"
        >
          核对旧档并确认交接
        </button>
      </div>

      <p class="archive-message" data-testid="archive-message" :class="lastOk ? 'ok-text' : 'error-text'">
        {{ message }}
      </p>

      <footer class="archive-note">
        档案保全与现行台账分开保存：截断段与样例记录不能充作旧档证据，未核对的原档记录不会进入现行清单。
      </footer>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

import * as archive from '@/domain/archive'
import type { ArchiveFlags } from '@/domain/archive/types'

const props = defineProps<{ moduleKey: string; rowId: number }>()
const emit = defineEmits<{ (event: 'close'): void; (event: 'done'): void }>()

const flags = ref<ArchiveFlags>({ archiveReadable: true, restoreWritable: true })
// 不预填现行台账行自己的登记编号：核的是单独保全的旧档（如 SG-ARCH-410），
// 只有该原单已保存过绑定/核档结果时才回填旧档编号。
const archiveNo = ref('')
const message = ref('')
const lastOk = ref(false)
const info = ref<ReturnType<typeof archive.getTurnoverArchiveInfo> | null>(null)

function refreshFlags() {
  flags.value = archive.getFlags()
}

function refreshInfo() {
  if (props.moduleKey === 'turnover') {
    info.value = archive.getTurnoverArchiveInfo(props.rowId)
    if (info.value?.archiveNo && !archiveNo.value) archiveNo.value = info.value.archiveNo
  }
}

onMounted(() => {
  refreshFlags()
  refreshInfo()
})

function show(result: { ok: boolean; message: string }) {
  lastOk.value = result.ok
  message.value = result.message
  // 开关可能被应急演练/试验从存储侧改动，每次回执后重新对齐，避免用过期状态续办。
  refreshFlags()
  refreshInfo()
}

function patchFlag(field: keyof ArchiveFlags) {
  if (field === 'archiveReadable') {
    archive.setArchiveReadable(flags.value.archiveReadable)
  } else {
    archive.setRestoreWritable(flags.value.restoreWritable)
  }
  refreshFlags()
}

function bindLink() {
  show(archive.bindTurnoverArchive(props.rowId, archiveNo.value))
}

function verifyOnly() {
  const result = archive.verifyContractorArchive(archiveNo.value)
  if (result.ok) {
    show({ ok: true, message: `核对通过：登记编号「${archiveNo.value}」原状态为「${result.originalStatus}」` })
  } else {
    show({ ok: false, message: result.reason ?? '核对未通过' })
  }
}

function restore() {
  show(archive.restoreContractorRecord(archiveNo.value))
  if (lastOk.value) emit('done')
}

function confirmHandover() {
  const result = archive.confirmTurnoverWithArchive(props.rowId)
  show(result)
  if (result.ok) emit('done')
}
</script>

<style scoped>
.archive-modal { width: min(640px, 100%); }
.archive-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.archive-head h3 { margin: 0; }
.archive-flag-row { display: flex; gap: 16px; background: #f6f8fb; border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; }
.archive-flag { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.archive-bind { display: flex; gap: 10px; align-items: flex-end; margin: 14px 0; }
.archive-bind label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.archive-bind input { border: 1px solid #9eafa4; border-radius: 6px; padding: 8px; min-width: 220px; }
.archive-info { display: grid; grid-template-columns: 110px 1fr; gap: 6px 12px; margin: 12px 0; padding: 12px; background: #fafbfc; border: 1px solid var(--border); border-radius: 8px; font-size: 13px; }
.archive-info dt { color: var(--muted); }
.archive-info dd { margin: 0; }
.archive-empty { grid-column: 1 / -1; color: var(--muted); }
.archive-actions { display: flex; flex-wrap: wrap; gap: 10px; margin: 14px 0 8px; }
.archive-message { min-height: 20px; font-size: 13px; margin: 6px 0; }
.ok-text { color: #176b4b; }
.archive-note { font-size: 12px; color: var(--muted); border-top: 1px solid var(--border); padding-top: 10px; }
</style>
