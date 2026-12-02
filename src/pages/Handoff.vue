<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import { plateConflicts } from '../core/plates'
import { gauges } from '../domain/packing'
import type { CredentialRecord, Snapshot } from '../core/types'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const error = ref('')
const feedback = ref<{ text: string; error: boolean } | null>(null)
const openedCredential = ref<string>('')
const fileInput = ref<HTMLInputElement>()

const run = computed(() => app.state.runs.find(row => row.id === selected.value) ?? app.state.runs[0])
const signed = computed(() => app.state.handoffs.find(item => item.runId === run.value?.id))
const conflicts = computed(() => plateConflicts(app.state))
const verifiedCredentials = computed(() => app.state.credentials.filter(record => record.check.status === 'verified'))
const otherCredentials = computed(() => app.state.credentials.filter(record => record.check.status !== 'verified'))
const openRecord = computed(() => app.state.credentials.find(record => record.id === openedCredential.value))
const detailRun = computed<Snapshot | undefined>(() => openRecord.value?.credential.run ?? run.value)
const detailManifest = computed(() => detailRun.value?.manifest)
const statusLabel: Record<CredentialRecord['check']['status'], { label: string; tone: 'good' | 'warn' | 'neutral' }> = {
  verified: { label: '复算通过', tone: 'good' },
  reference: { label: '只供查阅', tone: 'neutral' },
  mismatch: { label: '复算不符', tone: 'warn' },
  invalid: { label: '结构损坏', tone: 'warn' },
}

function choose(id: string) {
  selected.value = id
  openedCredential.value = ''
  note.value = ''
  error.value = ''
}
function openCredential(id: string) {
  openedCredential.value = id
  note.value = ''
  error.value = ''
}
async function pickFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const text = await file.text()
  const outcome = workspace.importCredential(file.name, text)
  feedback.value = { text: outcome.message, error: outcome.error }
  input.value = ''
}
function chooseOption(plate: string, key: string) {
  error.value = workspace.choosePlateOption(plate, key)
}
function reselect(plate: string) {
  error.value = workspace.resetPlateOption(plate)
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="两班离线排版后在此合并锁版凭证：逐行复算、同版号配法裁决后再交印。" />

    <section v-for="conflict in conflicts" :key="conflict.plate" class="panel conflict-panel" :data-blocked="!conflict.selectedKey">
      <div class="conflict-head">
        <h2>版号「{{ conflict.plate }}」{{ conflict.selectedKey ? '师傅已选定配法' : '暂停交印：存在两份可复算的不同配法' }}</h2>
        <StatusPill :tone="conflict.selectedKey ? 'good' : 'warn'">{{ conflict.selectedKey ? '已选定' : '待师傅选定' }}</StatusPill>
      </div>
      <p>两份配法都完整保留，请师傅（复核员）选定其一；任一新凭证并入后，既有选定作废、必须重选。</p>
      <div class="option-grid">
        <button v-for="option in conflict.options" :key="option.key" class="option-card"
          :aria-pressed="conflict.selectedKey === option.key" :disabled="app.state.role !== 'reviewer'"
          @click="chooseOption(conflict.plate, option.key)">
          <strong>配法 {{ option.key.slice(0, 8) }}</strong>
          <small>{{ option.credentials.length }} 份接班凭证 · 指纹 {{ option.key.slice(0, 8) }}</small>
          <small v-if="conflict.selectedKey === option.key" class="option-picked">当前选定</small>
        </button>
      </div>
      <div class="actions action-row">
        <AppButton v-if="conflict.selectedKey" :disabled="app.state.role !== 'reviewer'" @click="reselect(conflict.plate)">要求重选</AppButton>
        <small v-if="app.state.role !== 'reviewer'">切换到复核员后可代表师傅选定。</small>
      </div>
    </section>

    <div class="work-grid">
      <div class="result-stack">
        <section class="panel">
          <div class="actions"><h2>接班凭证导入</h2></div>
          <p>选择另一台离线电脑导出的凭证文件，系统只凭文件内的字粒宽度、登版顺序和盘余逐行复算。</p>
          <input ref="fileInput" type="file" accept="application/json,.json" class="credential-file"
            :disabled="app.state.role === 'reader'" @change="pickFile" />
          <p v-if="feedback" class="feedback" :class="{ 'feedback-ok': !feedback.error }" role="alert">{{ feedback.text }}</p>
        </section>

        <section class="panel">
          <h2>已复算凭证（{{ verifiedCredentials.length }}）</h2>
          <div v-if="!verifiedCredentials.length" class="empty">还没有通过复算的接班凭证。</div>
          <div class="run-list">
            <button v-for="record in verifiedCredentials" :key="record.id" class="run-choice"
              :aria-pressed="openedCredential === record.id" @click="openCredential(record.id)">
              <strong>{{ record.credential.run.manifest?.plate ?? record.credential.run.scenario }}</strong>
              <small>{{ record.fileName }} · 导入于 {{ rowTime(record.importedAt) }}</small>
              <small>指纹 {{ record.credential.run.manifest?.fingerprint.slice(0, 8) }} · 配法 {{ record.credential.run.manifest?.optionKey.slice(0, 8) }}</small>
            </button>
          </div>
        </section>

        <section v-if="otherCredentials.length" class="panel">
          <h2>只供查阅与复算不符（{{ otherCredentials.length }}）</h2>
          <div class="run-list">
            <button v-for="record in otherCredentials" :key="record.id" class="run-choice"
              :aria-pressed="openedCredential === record.id" @click="openCredential(record.id)">
              <strong>{{ record.fileName }} <StatusPill :tone="statusLabel[record.check.status].tone">{{ statusLabel[record.check.status].label }}</StatusPill></strong>
              <small>{{ record.check.reason }}</small>
              <small v-if="record.check.mismatchRow">第一处差异：{{ record.check.mismatchRow }}<template v-if="record.check.mismatchField"> · {{ record.check.mismatchField }}</template><template v-if="record.check.expected !== undefined">（应为 {{ record.check.expected }}，实为 {{ record.check.actual }}）</template></small>
            </button>
          </div>
        </section>

        <section class="panel"><h2>本机演算历史</h2><div class="run-list">
          <button v-for="row in app.state.runs" :key="row.id" class="run-choice" :aria-pressed="!openedCredential && run?.id === row.id" @click="choose(row.id)">
            <strong>{{ row.scenario }}<template v-if="row.manifest"> · 版号「{{ row.manifest.plate }}」</template></strong>
            <small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入</small>
          </button>
        </div></section>

        <section v-if="run" class="panel">
          <div class="actions"><h2>交接凭证</h2><StatusPill :tone="signed ? 'good' : 'neutral'">{{ signed ? '已签发' : '待签发' }}</StatusPill></div>
          <p v-if="signed" class="signed-note">{{ signed.note }}<br /><small>{{ rowTime(signed.at) }}</small></p>
          <label v-else class="field"><span>交接说明</span><textarea v-model="note" rows="3" :disabled="app.state.role !== 'reviewer'" /></label>
          <div class="actions action-row">
            <AppButton v-if="!signed" primary :disabled="app.state.role !== 'reviewer'" @click="error = workspace.sign(run.id, note)">{{ meta.handoff }}</AppButton>
            <AppButton :disabled="!signed || app.state.role === 'reader'" @click="exportHandoff(run, signed)">导出凭证</AppButton>
          </div>
          <p v-if="error" class="feedback" role="alert">{{ error }}</p>
          <p v-if="!signed && app.state.role !== 'reviewer'">请切换到复核员签发。</p>
        </section>
      </div>

      <div class="result-stack">
        <section v-if="openRecord" class="panel">
          <div class="actions">
            <h2>{{ openRecord.fileName }}</h2>
            <StatusPill :tone="statusLabel[openRecord.check.status].tone">{{ statusLabel[openRecord.check.status].label }}</StatusPill>
          </div>
          <p>{{ openRecord.check.reason }}</p>
          <p v-if="openRecord.check.mismatchRow" class="feedback" role="alert">
            第一处差异：{{ openRecord.check.mismatchRow }}<template v-if="openRecord.check.mismatchField"> · {{ openRecord.check.mismatchField }}</template>
            <template v-if="openRecord.check.expected !== undefined">（应为 {{ openRecord.check.expected }}，实为 {{ openRecord.check.actual }}）</template>
          </p>
          <small>来源演算 {{ openRecord.credential.run.id.slice(0, 8) }} · 试排时间 {{ openRecord.sourceAt ? rowTime(openRecord.sourceAt) : '未知' }}</small>
        </section>
        <section v-if="detailManifest" class="panel">
          <h2>逐行复算台账</h2>
          <p>版框 {{ detailManifest.line }} 点 · 每处留白 {{ detailManifest.gap }} 点 · 开盘盘余 8/5/3 点：{{ detailManifest.initialStock.join(' / ') }} 片</p>
          <div class="table-scroll">
            <table>
              <thead><tr><th>登版</th><th>版线</th><th>字粒宽度</th><th>需补</th><th>取用（8/5/3）</th><th>残量</th><th>取后盘余</th></tr></thead>
              <tbody>
                <tr v-for="row in detailManifest.rows" :key="row.id">
                  <td>{{ row.order }}</td>
                  <td>{{ row.name }}</td>
                  <td class="mono">{{ row.widths.join(', ') }}（{{ row.trace.body }}）</td>
                  <td class="mono">{{ row.trace.need }}</td>
                  <td class="mono">{{ row.trace.pieces.join(' / ') }}</td>
                  <td class="mono" :class="{ warn: row.trace.residual > 0 }">{{ row.trace.residual }}</td>
                  <td class="mono">{{ row.trace.stockAfter.join(' / ') }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <small>片数档位：{{ gauges.join('、') }} 点。复算按登版序逐行扣减共享盘余。</small>
        </section>
        <ResultPanel v-if="detailRun" :result="detailRun.result" />
      </div>
    </div>
    <section v-if="!run && !openRecord" class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>
