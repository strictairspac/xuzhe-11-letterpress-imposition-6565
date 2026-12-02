/* 离线自测：esbuild 打包后由 Node 运行（见 package.json 的 selftest 脚本）。 */
import { packLines, verifyTrace, type LeadStock, type RowData } from '../src/domain/packing.ts'
import { evaluate, buildRows } from '../src/domain/analysis.ts'
import { createSnapshot } from '../src/core/snapshots.ts'
import { inspectCredential, recomputeFingerprint, safeParseCredential } from '../src/core/credentials.ts'
import { plateConflicts } from '../src/core/plates.ts'
import { fingerprint } from '../src/core/manifest.ts'
import type { CredentialFile, Item, Parameters } from '../src/core/types.ts'

let passed = 0
let failed = 0
function check(name: string, condition: boolean, detail = '') {
  if (condition) { passed += 1; console.log('  ✓', name) }
  else { failed += 1; console.error('  ✗', name, detail) }
}

const baseItems: Item[] = [
  { id: 'J01', name: '题头', group: 'g', values: { order: 1, widths: '30,30,30,30,30', spaces: 2 }, note: '' },
  { id: 'J02', name: '落款', group: 'g', values: { order: 2, widths: '28,28,27,26,28', spaces: 2 }, note: '' },
]
const params: Parameters = { plate: '测试版·A', line: 168, gap: 2, small: 14, medium: 14, large: 14 }

// 1. 逐行台账与复算
{
  const { rows } = buildRows(baseItems, params)
  const stock: LeadStock = [14, 14, 14]
  const packing = packLines(rows, stock)
  check('packLines 行数齐全', packing.traces.length === 2)
  check('首行盘余接续开盘库存', packing.traces[0].stockBefore.every((v, i) => v === stock[i]))
  check('次行取铅前盘余接续首行取后盘余', packing.traces[1].stockBefore.every((v, i) => v === packing.traces[0].stockAfter[i]))
  check('每行复算通过', rows.every((row, i) => verifyTrace(row, row && packing.traces[i]).ok))
  const tampered: RowData = { ...rows[0], widths: [...rows[0].widths, 5] }
  const bad = verifyTrace(tampered, packing.traces[0])
  check('篡改字粒宽度即复算不符并指出字段', !bad.ok && bad.field === '字粒宽度合计')
  check('篡改后给出应为与实为', bad.expected === packing.traces[0].body && bad.actual === packing.traces[0].body + 5)
}

// 2. 快照带清单、指纹确定性
{
  const runA = createSnapshot(baseItems, params, '方案一')
  const runB = createSnapshot(baseItems, params, '方案一')
  check('新快照带清单', !!runA.manifest && runA.manifest.rows.length === 2)
  check('同输入指纹确定（与 run id 无关）', runA.manifest!.fingerprint === runB.manifest!.fingerprint)
  check('同输入配法指纹确定', runA.manifest!.optionKey === runB.manifest!.optionKey)
  check('指纹为 8 位十六进制', /^[0-9a-f]{8}$/.test(runA.manifest!.fingerprint))
  check('FNV 已知向量', fingerprint('') === '811c9dc5' && fingerprint('a') === 'e40c292c')
}

// 3. 完整凭证复算通过
{
  const run = createSnapshot(baseItems, params, '方案一')
  const file: CredentialFile = { format: 'lockplate-credential/2', workspace: '台A', run, handoff: null }
  const result = inspectCredential(file)
  check('完整凭证复算通过', result.status === 'verified', result.reason)
}

// 4. 旧凭证缺清单 -> 只供查阅
{
  const oldRun = createSnapshot(baseItems, params, '旧方案')
  const { manifest: _drop, ...legacyRun } = oldRun
  const legacy: CredentialFile = { workspace: '旧台', run: legacyRun as CredentialFile['run'], handoff: null }
  const result = inspectCredential(legacy)
  check('旧凭证标为只供查阅', result.status === 'reference', result.reason)
}

// 5. 第一处差异：篡改台账残量（同步重算指纹，确保走到逐行复算）
{
  const run = createSnapshot(baseItems, params, '方案一')
  const tampered = structuredClone(run)
  tampered.manifest!.rows[1].trace.residual += 1
  tampered.manifest!.fingerprint = recomputeFingerprint(tampered.manifest!)
  const result = inspectCredential({ run: tampered, handoff: null })
  check('篡改残量标为复算不符', result.status === 'mismatch')
  check('指出第一处差异所在行', result.mismatchRow?.startsWith('2') === true, result.mismatchRow ?? '')
  check('指出差异字段为剩余松动', result.mismatchField === '剩余松动')
}

// 6. 指纹防改动：改宽度后不重算指纹，应在指纹处被拦下
{
  const run = createSnapshot(baseItems, params, '方案一')
  const tampered = structuredClone(run)
  tampered.manifest!.rows[0].widths[0] += 1
  const result = inspectCredential({ run: tampered, handoff: null })
  check('改字粒宽度触发指纹不符', result.status === 'mismatch' && result.mismatchField === '清单指纹')
}

// 7. 盘余接续断裂被拦截（同步重算指纹，确保走到逐行复算）
{
  const run = createSnapshot(baseItems, params, '方案一')
  const tampered = structuredClone(run)
  tampered.manifest!.rows[1].trace.stockBefore[0] += 1
  tampered.manifest!.fingerprint = recomputeFingerprint(tampered.manifest!)
  const result = inspectCredential({ run: tampered, handoff: null })
  // 逐行复算先发现取后盘余对不上；若仅破坏接续关系，也会在盘余接续处被拦。
  check('盘余接续断裂标为复算不符', result.status === 'mismatch' && (result.mismatchField === '8 点盘余' || result.mismatchField === '盘余接续'), result.reason)
}

// 8. 同版号两份不同配法 -> 暂停；选择后解除；新凭证作废重选
{
  const stockA: Parameters = { plate: '同版·X', line: 168, gap: 2, small: 14, medium: 14, large: 14 }
  const stockB: Parameters = { plate: '同版·X', line: 168, gap: 2, small: 2, medium: 2, large: 2 }
  const runA = createSnapshot(baseItems, stockA, '宽盘')
  const runB = createSnapshot(baseItems, stockB, '紧盘')
  check('两份配法指纹不同', runA.manifest!.optionKey !== runB.manifest!.optionKey)
  const state = {
    items: baseItems, runs: [runA], handoffs: [], role: 'reviewer' as const,
    credentials: [
      { id: 'c1', importedAt: new Date().toISOString(), fileName: 'b.json', check: { status: 'verified' as const, reason: '' }, credential: { run: runB, handoff: null } },
    ],
    plateSelection: {},
  }
  const conflicts = plateConflicts(state)
  check('同版号出现两种配法即暂停', conflicts.length === 1 && conflicts[0].options.length === 2 && conflicts[0].selectedKey === null)
  state.plateSelection = { '同版·X': runA.manifest!.optionKey }
  const afterPick = plateConflicts(state)
  check('师傅选定后记录所选配法', afterPick[0].selectedKey === runA.manifest!.optionKey)
  const stockC: Parameters = { plate: '同版·X', line: 168, gap: 2, small: 0, medium: 20, large: 20 }
  const runC = createSnapshot(baseItems, stockC, '另盘')
  check('第三份配法与前两份都不同', runC.manifest!.optionKey !== runA.manifest!.optionKey && runC.manifest!.optionKey !== runB.manifest!.optionKey)
  state.credentials.push({ id: 'c2', importedAt: new Date().toISOString(), fileName: 'c.json', check: { status: 'verified' as const, reason: '' }, credential: { run: runC, handoff: null } })
  const afterChange = plateConflicts(state)
  // 纯函数裁决：旧选定仍指向仍存在的配法时保留；导入工作区会主动清掉该选定（见端到端用例）
  check('新配法进入后出现三个待选配法', afterChange[0].options.length === 3)
  state.plateSelection = { '同版·X': '已失效的配法指纹' }
  check('选定的配法消失后自动判定需重选', plateConflicts(state)[0].selectedKey === null)
}

// 9. JSON 解析防线
{
  const run = createSnapshot(baseItems, params, '方案一')
  const parseOk = safeParseCredential(JSON.stringify({ format: 'lockplate-credential/2', run, handoff: null }))
  check('合法 JSON 可解析', parseOk.ok)
  check('损坏 JSON 被拒绝', !safeParseCredential('{ broken').ok)
  check('缺演算记录被拒绝', !safeParseCredential(JSON.stringify({ run: null })).ok)
}

// 10. 新结果带台账
{
  const result = evaluate(baseItems, params)
  check('evaluate 结果带逐行台账', !!result.trace && result.trace.traces.length === 2)
}

// 11. 端到端：localStorage 垫片下的工作区导入去重、暂停闸口与重选
{
  const store = new Map<string, string>()
  ;(globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
  const { workspace } = await import('../src/core/state.ts')
  workspace.role('reviewer')
  const stockA: Parameters = { plate: '端到端·P', line: 168, gap: 2, small: 14, medium: 14, large: 14 }
  const stockB: Parameters = { plate: '端到端·P', line: 168, gap: 2, small: 2, medium: 2, large: 2 }
  const runA = createSnapshot(baseItems, stockA, '宽盘')
  const runB = createSnapshot(baseItems, stockB, '紧盘')
  const fileA: CredentialFile = { format: 'lockplate-credential/2', run: runA, handoff: null }
  const fileB: CredentialFile = { format: 'lockplate-credential/2', run: runB, handoff: null }

  const first = workspace.importCredential('a.json', JSON.stringify(fileA))
  check('首次导入可复算凭证被收录', !first.error && workspace.state().credentials.length === 1, first.message)
  const again = workspace.importCredential('a-copy.json', JSON.stringify(fileA))
  check('重试导入同一凭证不重复收录', !again.error && workspace.state().credentials.length === 1, again.message)

  // 旧凭证（无清单）不写入接班记录冲突裁决
  const { manifest: _drop, ...legacyRun } = createSnapshot(baseItems, stockA, '旧')
  const legacy = workspace.importCredential('old.json', JSON.stringify({ run: legacyRun, handoff: null }))
  check('旧凭证标只供查阅且不入裁决', !legacy.error && workspace.state().credentials.filter(c => c.check.status === 'verified').length === 1, legacy.message)

  workspace.importCredential('b.json', JSON.stringify(fileB))
  const blocked = plateConflicts(workspace.state())
  check('两份不同配法触发暂停', blocked.some(c => c.plate === '端到端·P' && c.selectedKey === null))
  const blockedRun = workspace.run(stockB, '紧盘', baseItems.map(i => i.id))
  check('暂停期间禁止再演算该版号', typeof blockedRun === 'string' && blockedRun.includes('暂停交印'))

  const pick = workspace.choosePlateOption('端到端·P', runA.manifest!.optionKey)
  check('师傅可选定配法', pick === '' && plateConflicts(workspace.state())[0].selectedKey === runA.manifest!.optionKey)

  // 暂停期间签发被拦；选定后同版号演算与签发恢复
  const localRun = createSnapshot(baseItems, stockA, '本机宽盘')
  workspace.state().runs.unshift(localRun)
  workspace.resetPlateOption('端到端·P')
  const blockedSign = workspace.sign(localRun.id, '交接说明')
  check('未选定配法时签发被暂停闸口拦截', typeof blockedSign === 'string' && blockedSign.includes('暂停交印'))
  workspace.choosePlateOption('端到端·P', runA.manifest!.optionKey)
  const signOk = workspace.sign(localRun.id, '师傅选定后的交接说明')
  check('选定配法后可以签发', signOk === '' && workspace.state().handoffs.some(h => h.runId === localRun.id))
  // 第三份配法进入，旧选定作废
  const stockC: Parameters = { plate: '端到端·P', line: 168, gap: 2, small: 0, medium: 20, large: 20 }
  const runC = createSnapshot(baseItems, stockC, '另盘')
  workspace.importCredential('c.json', JSON.stringify({ format: 'lockplate-credential/2', run: runC, handoff: null }))
  check('新配法并入后旧选定作废需重选', plateConflicts(workspace.state())[0].selectedKey === null)

  // 复算不符的凭证不写入接班记录（换新 run id，避免撞上重复导入判定）
  const bad = structuredClone(runA)
  bad.id = crypto.randomUUID()
  bad.manifest!.rows[0].widths[0] += 1
  const mismatch = workspace.importCredential('bad.json', JSON.stringify({ format: 'lockplate-credential/2', run: bad, handoff: null }))
  check('复算不符被拒且不参与裁决', mismatch.error && workspace.state().credentials.filter(c => c.check.status === 'verified').length === 3, mismatch.message)
}

console.log(`\n${passed} 通过，${failed} 失败`)
if (failed) process.exit(1)
