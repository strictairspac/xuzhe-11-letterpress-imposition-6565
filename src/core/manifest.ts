import type { LayoutManifest, ManifestRow, Parameters } from './types'
import type { PackResult, RowData, RowTrace } from '../domain/packing'

/** FNV-1a 32 位，输入按 UTF-8 取字节，离线浏览器与 Node 结果一致。 */
export function fingerprint(text: string): string {
  let hash = 0x811c9dc5
  const bytes = new TextEncoder().encode(text)
  for (const byte of bytes) {
    hash ^= byte
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** 同版号身份：版框、留白、每行字粒宽度与登版顺序一致即视为同一版。不看空铅怎么配。 */
export function plateIdentity(plate: string, line: number, gap: number, rows: RowData[]): string {
  const rowsKey = [...rows]
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map(row => `${row.id}|${row.name}|${row.order}|${row.widths.join('.')}|${row.spaces}`)
    .join('//')
  return fingerprint(`plate:1:${plate}|${line}|${gap}::${rowsKey}`)
}

/** 一种配法的身份：每行取用片数与行内残量的完整序列。 */
export function optionFingerprint(traces: RowTrace[]): string {
  const key = [...traces]
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map(trace => `${trace.id}:${trace.pieces.join('.')}:${trace.residual}`)
    .join('//')
  return fingerprint('option:1:' + key)
}

export function buildManifest(plate: string, parameters: Parameters, rows: RowData[], packing: PackResult): LayoutManifest {
  const line = rows[0]?.line ?? Number(parameters.line) ?? 0
  const gap = rows[0]?.gap ?? Number(parameters.gap) ?? 0
  const traceById = new Map(packing.traces.map(trace => [trace.id, trace]))
  const manifestRows: ManifestRow[] = [...rows]
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map(row => ({
      id: row.id,
      name: row.name,
      order: row.order,
      line: row.line,
      widths: [...row.widths],
      spaces: row.spaces,
      gap: row.gap,
      trace: traceById.get(row.id) as RowTrace,
    }))
  const fullKey = JSON.stringify({ plate, line, gap, initial: packing.initial, rows: manifestRows })
  return {
    plate,
    line,
    gap,
    initialStock: [...packing.initial],
    rows: manifestRows,
    fingerprint: fingerprint('manifest:1:' + fullKey),
    optionKey: optionFingerprint(packing.traces),
  }
}
