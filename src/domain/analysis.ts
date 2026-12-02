import type { Item, Parameters, Result } from '../core/types'
import { chooseLead, gauges, type LeadStock } from './packing'

const integer = (value: unknown) => Math.max(0, Math.round(Number(value) || 0))

function rowWidth(value: unknown): number | null {
  const sizes = String(value).trim().split(/[,，\s]+/).map(Number)
  if (!sizes.length || sizes.some(size => !Number.isSafeInteger(size) || size <= 0 || size > 600)) return null
  return sizes.reduce((sum, size) => sum + size, 0)
}

export function evaluate(items: Item[], parameters: Parameters): Result {
  const line = Math.min(600, integer(parameters.line))
  const gap = integer(parameters.gap)
  const available: LeadStock = [integer(parameters.large), integer(parameters.medium), integer(parameters.small)]
  const queue = [...items].sort((a, b) => integer(a.values.order) - integer(b.values.order) || a.id.localeCompare(b.id))
  const findings: Result['findings'] = []
  const marks: Result['plot']['marks'] = []
  let perfect = 0
  let conflicts = 0
  let loose = 0
  for (const item of queue) {
    const body = rowWidth(item.values.widths)
    if (body === null) {
      conflicts += 1
      findings.push({ id: item.id, title: item.name, detail: '字粒宽度须录为正整数，且每粒在 600 点以内。', value: '待修正', tone: 'warn' })
      continue
    }
    const full = body + integer(item.values.spaces) * gap
    if (full > line) {
      conflicts += 1
      findings.push({ id: item.id, title: item.name, detail: `字粒加最小留白已占 ${full} 点，需换字粒或版框。`, value: `超 ${full - line} 点`, tone: 'warn' })
      marks.push({ label: item.name, value: full, limit: line, group: '超版' })
      continue
    }
    const fit = chooseLead(line - full, available)
    const residual = line - full - fit.used
    available[0] -= fit.pieces[0]
    available[1] -= fit.pieces[1]
    available[2] -= fit.pieces[2]
    if (!residual) perfect += 1
    loose += residual
    const picked = fit.pieces.flatMap((count, index) => count ? [`${gauges[index]} 点 × ${count}`] : []).join('、')
    findings.push({
      id: item.id, title: item.name, detail: `字粒与最少留白 ${full} 点 · ${picked || '无需额外空铅'}`,
      value: residual ? `余 ${residual} 点` : '齐版', tone: residual ? 'warn' : 'good',
    })
    marks.push({ label: item.name, value: full + fit.used, limit: line, group: residual ? '待补' : '齐版' })
  }
  return {
    headline: !items.length ? '尚无版线' : conflicts ? `${conflicts} 行需换字粒或改版` : loose ? '余量需要补铅' : '本版每行均已齐宽',
    summary: `版框净宽 ${line} 点，依次锁定登版顺序并扣除共享空铅库存。`,
    metrics: [
      { label: '齐版行数', value: `${perfect} / ${items.length}`, detail: '填平版框净宽的行数' },
      { label: '待补松动', value: `${loose} 点`, detail: '排除超宽后的剩余缺量' },
      { label: '盘中余量', value: `${available[2]} / ${available[1]} / ${available[0]}`, detail: '3 点 / 5 点 / 8 点空铅片' },
    ],
    findings,
    plot: { title: '各行锁版后的实际宽度', unit: '点', variant: 'bars', marks },
  }
}
