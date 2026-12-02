import type { Item, Parameters, Result } from '../core/types'
import { gauges, packLines, type LeadStock, type RowData } from './packing'

const integer = (value: unknown) => Math.max(0, Math.round(Number(value) || 0))

export function parseWidths(value: unknown): number[] | null {
  const sizes = String(value).trim().split(/[,，\s]+/).filter(Boolean).map(Number)
  if (!sizes.length || sizes.some(size => !Number.isSafeInteger(size) || size <= 0 || size > 600)) return null
  return sizes
}

export function buildRows(items: Item[], parameters: Parameters): { rows: RowData[]; bad: Item[] } {
  const line = Math.min(600, integer(parameters.line))
  const gap = integer(parameters.gap)
  const rows: RowData[] = []
  const bad: Item[] = []
  for (const item of items) {
    const widths = parseWidths(item.values.widths)
    if (widths === null) {
      bad.push(item)
      continue
    }
    rows.push({
      id: item.id,
      name: item.name,
      order: integer(item.values.order) || 1,
      line,
      widths,
      spaces: integer(item.values.spaces),
      gap,
    })
  }
  return { rows, bad }
}

export function evaluate(items: Item[], parameters: Parameters): Result {
  const available: LeadStock = [integer(parameters.large), integer(parameters.medium), integer(parameters.small)]
  const { rows, bad } = buildRows(items, parameters)
  const packing = packLines(rows, available)
  const findings: Result['findings'] = []
  const marks: Result['plot']['marks'] = []
  let conflicts = bad.length
  for (const item of bad) {
    findings.push({ id: item.id, title: item.name, detail: '字粒宽度须录为正整数，且每粒在 600 点以内。', value: '待修正', tone: 'warn' })
  }
  const traceById = new Map(packing.traces.map(trace => [trace.id, trace]))
  const rowById = new Map(rows.map(row => [row.id, row]))
  for (const item of [...items].sort((a, b) => integer(a.values.order) - integer(b.values.order) || a.id.localeCompare(b.id))) {
    const trace = traceById.get(item.id)
    if (!trace) continue
    const line = rowById.get(item.id)?.line ?? 0
    if (trace.need < 0) {
      conflicts += 1
      findings.push({ id: item.id, title: item.name, detail: `字粒加最小留白已占 ${trace.full} 点，需换字粒或版框。`, value: `超 ${-trace.need} 点`, tone: 'warn' })
      marks.push({ label: item.name, value: trace.full, limit: line, group: '超版' })
      continue
    }
    const picked = trace.pieces.flatMap((count, index) => count ? [`${gauges[index]} 点 × ${count}`] : []).join('、')
    findings.push({
      id: item.id, title: item.name, detail: `字粒与最少留白 ${trace.full} 点 · ${picked || '无需额外空铅'}`,
      value: trace.residual ? `余 ${trace.residual} 点` : '齐版', tone: trace.residual ? 'warn' : 'good',
    })
    marks.push({ label: item.name, value: trace.full + trace.used, limit: line, group: trace.residual ? '待补' : '齐版' })
  }
  return {
    headline: !items.length ? '尚无版线' : conflicts ? `${conflicts} 行需换字粒或改版` : packing.loose ? '余量需要补铅' : '本版每行均已齐宽',
    summary: `版框净宽 ${rows[0]?.line ?? Math.min(600, integer(parameters.line))} 点，依次锁定登版顺序并扣除共享空铅库存。`,
    metrics: [
      { label: '齐版行数', value: `${packing.perfect} / ${items.length}`, detail: '填平版框净宽的行数' },
      { label: '待补松动', value: `${packing.loose} 点`, detail: '排除超宽后的剩余缺量' },
      { label: '盘中余量', value: `${packing.final[2]} / ${packing.final[1]} / ${packing.final[0]}`, detail: '3 点 / 5 点 / 8 点空铅片' },
    ],
    findings,
    plot: { title: '各行锁版后的实际宽度', unit: '点', variant: 'bars', marks },
    trace: packing,
  }
}
