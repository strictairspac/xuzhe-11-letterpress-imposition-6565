import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState } from './storage'
import { createSnapshot } from './snapshots'
import { validateFields } from './validation'
import { inspectCredential, safeParseCredential } from './credentials'
import { isPlateBlocked, plateConflicts, verifiedFingerprints } from './plates'
import type { CredentialFile, CredentialRecord, Item, Parameters, Role, State } from './types'

export function createWorkspace() {
  let current: State = readState() ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator', credentials: [], plateSelection: {} }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      const plate = String(parameters.plate ?? '').trim()
      if (isPlateBlocked(current, plate)) return `版号「${plate}」存在两份可复算的不同配法且尚未由师傅选定，已暂停交印，不能再出新版台锁版单。`
      try {
        const run = createSnapshot(items, parameters, scenario)
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      const run = current.runs.find(row => row.id === runId)
      if (!run) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      if (run.manifest && isPlateBlocked(current, run.manifest.plate)) {
        return `版号「${run.manifest.plate}」有两份可复算的不同配法待师傅选定，已暂停交印，暂不能签发。`
      }
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
    /**
     * 合并接班凭证：只凭凭证自身逐行复算。
     * 重试导入同一份凭证不会重复收录；复算不符与只供查阅的凭证不写入接班记录，
     * 也不会参与版号配法冲突裁决。
     */
    importCredential(fileName: string, text: string): { message: string; error: boolean } {
      if (current.role === 'reader') return { message: '访客仅可查看，不能导入凭证。', error: true }
      const parsed = safeParseCredential(text)
      if (!parsed.ok) return { message: parsed.reason, error: true }
      const file: CredentialFile = parsed.file
      const check = inspectCredential(file)
      if (check.status === 'verified' && file.run.manifest) {
        const fingerprintId = file.run.manifest.fingerprint
        const fingerprints = verifiedFingerprints(current)
        if (fingerprints.has(fingerprintId)) {
          return { message: '这份凭证此前已收录，重复导入不会重复登记。', error: false }
        }
        if (current.runs.some(run => run.manifest?.fingerprint === fingerprintId)) {
          return { message: '这份凭证与本机已有演算完全相同，无需重复收录。', error: false }
        }
      } else if (current.credentials.some(record => record.credential.run.id === file.run.id)) {
        return { message: '这份凭证此前已导入（只供查阅或复算不符），不会重复收录。', error: false }
      }
      const record: CredentialRecord = {
        id: crypto.randomUUID(),
        importedAt: new Date().toISOString(),
        fileName,
        sourceAt: file.run.at,
        check,
        credential: file,
      }
      // 新的可复算配法进入接班记录，该版号既有的师傅选定立即作废，需要重选。
      let plateSelection = current.plateSelection
      if (check.status === 'verified' && file.run.manifest && plateSelection[file.run.manifest.plate]) {
        plateSelection = { ...plateSelection }
        delete plateSelection[file.run.manifest.plate]
      }
      const failure = commit({ ...current, credentials: [record, ...current.credentials], plateSelection })
      if (failure) return { message: failure, error: true }
      if (check.status === 'verified') return { message: `凭证逐行复算通过，已并入接班记录。${check.reason}`, error: false }
      if (check.status === 'reference') return { message: `凭证登记为只供查阅，不写入接班记录。${check.reason}`, error: false }
      return { message: `凭证未通过复算，已标出第一处差异，不写入接班记录。${check.reason}`, error: true }
    },
    /** 师傅在两份配法之间做选择；选择后解除该版号的暂停。 */
    choosePlateOption(plate: string, optionKey: string) {
      if (current.role !== 'reviewer') return '请切换到复核员（师傅）后再选定配法。'
      const conflict = plateConflicts(current).find(item => item.plate === plate)
      if (!conflict) return '该版号当前没有待裁决的不同配法。'
      if (!conflict.options.some(option => option.key === optionKey)) return '所选配法已不在当前候选清单中，请重新选择。'
      return commit({ ...current, plateSelection: { ...current.plateSelection, [plate]: optionKey } })
    },
    resetPlateOption(plate: string) {
      if (current.role !== 'reviewer') return '请切换到复核员（师傅）后再操作。'
      const plateSelection = { ...current.plateSelection }
      delete plateSelection[plate]
      return commit({ ...current, plateSelection })
    },
  }
}

export const workspace = createWorkspace()
