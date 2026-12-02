import { fingerprint } from './manifest'
import { verifyTrace, type RowData, type RowTrace } from '../domain/packing'
import type { CredentialCheck, CredentialFile, LayoutManifest, ManifestRow } from './types'

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isStock = (value: unknown): value is [number, number, number] =>
  Array.isArray(value) && value.length === 3 && value.every(entry => Number.isSafeInteger(entry) && entry >= 0)

function rowFromManifest(row: ManifestRow): RowData {
  return { id: row.id, name: row.name, order: row.order, line: row.line, widths: row.widths, spaces: row.spaces, gap: row.gap }
}

function validManifest(value: unknown): value is LayoutManifest {
  if (!value || typeof value !== 'object') return false
  const manifest = value as LayoutManifest
  if (typeof manifest.plate !== 'string' || !manifest.plate.trim()) return false
  if (!isNumber(manifest.line) || !isNumber(manifest.gap) || !isStock(manifest.initialStock)) return false
  if (typeof manifest.fingerprint !== 'string' || typeof manifest.optionKey !== 'string') return false
  if (!Array.isArray(manifest.rows) || !manifest.rows.length) return false
  const seen = new Set<string>()
  for (const row of manifest.rows) {
    if (!row || typeof row !== 'object') return false
    if (typeof row.id !== 'string' || seen.has(row.id)) return false
    seen.add(row.id)
    if (typeof row.name !== 'string' || !Number.isSafeInteger(row.order) || row.order <= 0) return false
    if (!Array.isArray(row.widths) || !row.widths.length || row.widths.some(size => !Number.isSafeInteger(size) || size <= 0 || size > 600)) return false
    if (!Number.isSafeInteger(row.spaces) || row.spaces < 0) return false
    if (!isNumber(row.line) || !isNumber(row.gap) || row.line !== manifest.line || row.gap !== manifest.gap) return false
    const trace = row.trace as RowTrace | undefined
    if (!trace || !isStock(trace.pieces) || !isStock(trace.stockBefore) || !isStock(trace.stockAfter)) return false
    for (const key of ['body', 'gaps', 'full', 'need', 'used', 'residual', 'order'] as const) {
      if (!Number.isSafeInteger(trace[key])) return false
    }
    if (trace.body < 0 || trace.gaps < 0 || trace.full < 0 || trace.used < 0 || trace.residual < 0) return false
  }
  return true
}

export function recomputeFingerprint(manifest: LayoutManifest): string {
  const fullKey = JSON.stringify({
    plate: manifest.plate,
    line: manifest.line,
    gap: manifest.gap,
    initial: manifest.initialStock,
    rows: manifest.rows,
  })
  return fingerprint('manifest:1:' + fullKey)
}

/**
 * 复算一份凭证。复算不通过时只返回第一处差异；
 * 旧凭证缺少字粒宽度或清单，一律标为只供查阅。
 */
export function inspectCredential(file: CredentialFile): CredentialCheck {
  const run = file.run
  if (!run || typeof run !== 'object' || typeof run.id !== 'string') {
    return { status: 'invalid', reason: '凭证缺少演算记录，结构不完整。' }
  }
  const manifest = run.manifest
  if (!manifest) {
    return { status: 'reference', reason: '旧版凭证未带字粒宽度与逐行台账，只供查阅，不能复算，也不写入接班记录。' }
  }
  if (!validManifest(manifest)) {
    return { status: 'invalid', reason: '凭证清单结构不完整或字段越界，无法复算。' }
  }
  if (recomputeFingerprint(manifest) !== manifest.fingerprint) {
    return { status: 'mismatch', reason: '凭证清单指纹与内容不符，文件可能已被改动。', mismatchField: '清单指纹' }
  }
  let previous: RowTrace | undefined
  for (const row of manifest.rows) {
    const data = rowFromManifest(row)
    const check = verifyTrace(data, row.trace)
    if (!check.ok) {
      return {
        status: 'mismatch',
        reason: `第 ${row.order} 行「${row.name}」复算不符：${check.detail ?? check.field} 对不上。`,
        mismatchRow: `${row.order} · ${row.name}`,
        mismatchField: check.field,
        expected: check.expected,
        actual: check.actual,
      }
    }
    if (previous && row.order <= previous.order) {
      return { status: 'mismatch', reason: `第 ${row.order} 行「${row.name}」登版顺序未按递增排列。`, mismatchRow: `${row.order} · ${row.name}`, mismatchField: '登版顺序' }
    }
    previous = row.trace
  }
  // 首行盘余必须等于试排时的开盘库存，其后每行接续上一行盘余。
  const first = manifest.rows[0].trace
  if (first.stockBefore.some((count, index) => count !== manifest.initialStock[index])) {
    return { status: 'mismatch', reason: '首行取铅前盘余与凭证记录的开盘库存不一致。', mismatchRow: `${first.order} · ${manifest.rows[0].name}`, mismatchField: '开盘盘余' }
  }
  for (let index = 1; index < manifest.rows.length; index++) {
    const before = manifest.rows[index].trace.stockBefore
    const after = manifest.rows[index - 1].trace.stockAfter
    if (before.some((count, gauge) => count !== after[gauge])) {
      return { status: 'mismatch', reason: `第 ${manifest.rows[index].order} 行取铅前盘余未接续上一行盘余。`, mismatchRow: `${manifest.rows[index].order} · ${manifest.rows[index].name}`, mismatchField: '盘余接续' }
    }
  }
  return { status: 'verified', reason: '逐行复算通过，字粒宽度、登版顺序与盘余均与台账一致。' }
}

export function safeParseCredential(text: string): { ok: true; file: CredentialFile } | { ok: false; reason: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, reason: '文件不是有效的 JSON，无法读取凭证。' }
  }
  if (!parsed || typeof parsed !== 'object' || !(parsed as CredentialFile).run) {
    return { ok: false, reason: '文件缺少锁版凭证应有的演算记录。' }
  }
  return { ok: true, file: parsed as CredentialFile }
}
