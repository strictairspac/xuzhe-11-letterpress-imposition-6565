import type { PackResult, RowData } from '../domain/packing'

export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack' }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot; trace: PackResult }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result; manifest?: LayoutManifest }
export type Handoff = { runId: string; at: string; note: string }

/** 锁版凭证清单：带齐试排当时的字粒宽度、登版顺序和盘余，换台电脑可逐行复算。 */
export type LayoutManifest = {
  plate: string
  line: number
  gap: number
  initialStock: [number, number, number]
  rows: ManifestRow[]
  fingerprint: string
  optionKey: string
}

export type ManifestRow = {
  id: string
  name: string
  order: number
  line: number
  widths: number[]
  spaces: number
  gap: number
  trace: PackResult['traces'][number]
}

export type CredentialStatus = 'verified' | 'reference' | 'mismatch' | 'invalid'

export type CredentialCheck = {
  status: CredentialStatus
  reason: string
  mismatchRow?: string
  mismatchField?: string
  expected?: number
  actual?: number
}

export type CredentialRecord = {
  id: string
  importedAt: string
  fileName: string
  sourceAt?: string
  check: CredentialCheck
  credential: CredentialFile
}

export type CredentialFile = {
  format?: string
  workspace?: string
  run: Snapshot
  handoff: Handoff | null
}

export type PlateConflict = {
  plate: string
  options: { key: string; credentials: CredentialRecord[] }[]
  selectedKey: string | null
}

export type State = {
  items: Item[]
  runs: Snapshot[]
  handoffs: Handoff[]
  role: Role
  credentials: CredentialRecord[]
  plateSelection: Record<string, string | null>
}

export type { PackResult, RowData }
