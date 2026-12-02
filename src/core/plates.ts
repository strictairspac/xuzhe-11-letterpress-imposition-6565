import type { CredentialRecord, PlateConflict, Snapshot, State } from './types'

function snapshotOptions(runs: Snapshot[]): { plate: string; key: string; run: Snapshot }[] {
  const options: { plate: string; key: string; run: Snapshot }[] = []
  for (const run of runs) {
    if (run.manifest) options.push({ plate: run.manifest.plate, key: run.manifest.optionKey, run })
  }
  return options
}

/**
 * 汇总每个版号下可复算的不同配法。同一版号出现两份及以上不同配法即暂停交印；
 * 任一配法的身份发生变化（含新导入、重新复算）后，既有选定作废，需要师傅重选。
 */
export function plateConflicts(state: State): PlateConflict[] {
  const groups = new Map<string, Map<string, { credentials: CredentialRecord[]; runs: Snapshot[] }>>()
  const ensure = (plate: string, key: string) => {
    let plates = groups.get(plate)
    if (!plates) {
      plates = new Map()
      groups.set(plate, plates)
    }
    let option = plates.get(key)
    if (!option) {
      option = { credentials: [], runs: [] }
      plates.set(key, option)
    }
    return option
  }
  for (const record of state.credentials) {
    const manifest = record.check.status === 'verified' ? record.credential.run.manifest : undefined
    if (!manifest) continue
    ensure(manifest.plate, manifest.optionKey).credentials.push(record)
  }
  for (const entry of snapshotOptions(state.runs)) {
    ensure(entry.plate, entry.key).runs.push(entry.run)
  }
  return [...groups.entries()]
    .filter(([, options]) => options.size >= 2)
    .map(([plate, options]) => {
      const keys = [...options.keys()]
      const stored = state.plateSelection[plate] ?? null
      // 配法集合发生任何变化（新增第三份、某份身份改变等），旧选定一律作废，需重选。
      const selectedKey = stored && keys.includes(stored) ? stored : null
      return {
        plate,
        options: [...options.entries()].map(([key, value]) => ({ key, credentials: value.credentials })),
        selectedKey,
      }
    })
}

export function isPlateBlocked(state: State, plate: string): boolean {
  return plateConflicts(state).some(conflict => conflict.plate === plate && conflict.selectedKey === null)
}

/** 凭证指纹集合，供导入去重与页面展示。 */
export function verifiedFingerprints(state: State): Set<string> {
  const set = new Set<string>()
  for (const record of state.credentials) {
    if (record.check.status === 'verified' && record.credential.run.manifest) {
      set.add(record.credential.run.manifest.fingerprint)
    }
  }
  return set
}
