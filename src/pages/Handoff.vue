<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { handoffState } from '../core/handoff'
import { useWorkspace, workspace } from '../store'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'
import type { Handoff, Snapshot } from '../core/types'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const error = ref('')
const run = computed<Snapshot | undefined>(() => app.state.runs.find(row => row.id === selected.value) ?? app.state.runs[0])
const signed = computed<Handoff | undefined>(() => app.state.handoffs.find(item => item.runId === run.value?.id))
const signedState = computed(() => signed.value && run.value ? handoffState(signed.value, run.value, app.state.items) : undefined)

const ledger = computed(() => app.state.handoffs.map(handoff => {
  const linkedRun = app.state.runs.find(row => row.id === handoff.runId)
  return { handoff, linkedRun, state: handoffState(handoff, linkedRun, app.state.items) }
}))
const runHandoff = (runId: string) => app.state.handoffs.find(item => item.runId === runId)
const runHandoffState = (runId: string) => {
  const handoff = runHandoff(runId)
  const linkedRun = app.state.runs.find(row => row.id === runId)
  return handoff ? handoffState(handoff, linkedRun, app.state.items) : undefined
}
function choose(id: string) {
  selected.value = id
  note.value = ''
  error.value = ''
}
function signCurrent() {
  if (!run.value) return
  error.value = workspace.sign(run.value.id, note.value)
}
function exportRow(entry: { handoff: Handoff; linkedRun?: Snapshot }) {
  if (entry.linkedRun) exportHandoff(entry.linkedRun, entry.handoff)
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="检查输入快照和演算结论，签发并导出交接凭证；补录后旧凭证自动标记失效，原导出内容保持不变。" />
    <div v-if="run" class="work-grid">
      <div class="result-stack">
        <section class="panel" data-testid="credential-panel">
          <div class="actions credential-head">
            <h2>交接凭证</h2>
            <StatusPill :tone="signed ? (signedState === 'stale' ? 'warn' : 'good') : 'neutral'" data-testid="credential-status">
              {{ signed ? (signedState === 'stale' ? '已签发 · 已失效' : '已签发 · 有效') : '待签发' }}
            </StatusPill>
          </div>

          <div v-if="signed && signedState === 'stale'" class="stale-banner" role="status" data-testid="stale-banner">
            <strong>旧交接已失效：</strong>该凭证签发后量点记录发生补录或修改，需要在「{{ meta.modules[2] }}」用最新记录重新演算并签发。导出旧凭证仍保留原签发内容。
            <RouterLink class="app-link" to="/workbench">前往重新演算 →</RouterLink>
          </div>

          <p v-if="signed" class="signed-note">{{ signed.note }}<br /><small>{{ rowTime(signed.at) }}</small></p>
          <label v-else class="field"><span>交接说明</span><textarea v-model="note" rows="3" :disabled="app.state.role !== 'reviewer'" placeholder="写明本次覆盖的网格、边界与峰值角口径，例如：30°/90°/210°/270° 为相邻点插值推断。" /></label>
          <div class="actions action-row">
            <AppButton v-if="!signed" primary :disabled="app.state.role !== 'reviewer'" @click="signCurrent">{{ meta.handoff }}</AppButton>
            <AppButton :disabled="!signed || app.state.role === 'reader'" data-testid="export-current" @click="exportHandoff(run!, signed!)">导出凭证</AppButton>
          </div>
          <p v-if="error" class="feedback" role="alert">{{ error }}</p>
          <p v-if="!signed && app.state.role !== 'reviewer'" class="role-hint">请切换到复核员后签发；录入员可导出已签发凭证。</p>
        </section>

        <section class="panel" data-testid="handoff-ledger">
          <h2>签发记录</h2>
          <p v-if="!ledger.length" class="muted">还没有签发记录。选择一份演算，由复核员填写交接说明后签发。</p>
          <ul v-else class="handoff-ledger-list">
            <li v-for="entry in ledger" :key="entry.handoff.runId" class="ledger-row" :data-state="entry.state">
              <div class="ledger-main">
                <strong>{{ entry.linkedRun?.scenario ?? '演算已不存在' }}</strong>
                <small>{{ rowTime(entry.handoff.at) }} · {{ entry.handoff.note }}</small>
                <div class="ledger-actions">
                  <StatusPill :tone="entry.state === 'valid' ? 'good' : entry.state === 'stale' ? 'warn' : 'neutral'" data-testid="ledger-state">
                    {{ entry.state === 'valid' ? '有效' : entry.state === 'stale' ? '已失效（记录已补录/变更）' : '演算缺失' }}
                  </StatusPill>
                  <AppButton class="small-button" @click="choose(entry.handoff.runId)">查看演算</AppButton>
                  <AppButton class="small-button" :disabled="!entry.linkedRun || app.state.role === 'reader'" data-testid="export-ledger" @click="exportRow(entry)">导出原凭证</AppButton>
                </div>
              </div>
            </li>
          </ul>
        </section>

        <section class="panel">
          <h2>演算历史</h2>
          <div class="run-list">
            <button v-for="row in app.state.runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id" @click="choose(row.id)">
              <strong>{{ row.scenario }}</strong>
              <small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入</small>
              <small v-if="runHandoff(row.id)" :data-handoff-state="runHandoffState(row.id)">
                已签发 · {{ runHandoffState(row.id) === 'stale' ? '凭证已失效' : '凭证有效' }}
              </small>
            </button>
          </div>
        </section>
      </div>
      <ResultPanel :result="run.result" />
    </div>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>
