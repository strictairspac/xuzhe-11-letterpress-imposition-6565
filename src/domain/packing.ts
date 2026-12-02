export type LeadStock = [number, number, number]

export const gauges = [8, 5, 3] as const

export type RowData = {
  id: string
  name: string
  order: number
  line: number
  widths: number[]
  spaces: number
  gap: number
}

export type RowTrace = {
  id: string
  order: number
  body: number
  gaps: number
  full: number
  need: number
  pieces: LeadStock
  used: number
  residual: number
  stockBefore: LeadStock
  stockAfter: LeadStock
}

export type PackResult = {
  initial: LeadStock
  final: LeadStock
  conflicts: number
  loose: number
  perfect: number
  traces: RowTrace[]
}

export function cloneStock(stock: LeadStock): LeadStock {
  return [stock[0], stock[1], stock[2]]
}

function preferred(next: LeadStock, prior: LeadStock): boolean {
  const size = (stock: LeadStock) => stock[0] + stock[1] + stock[2]
  return size(next) < size(prior) || size(next) === size(prior) && (next[0] > prior[0] || next[0] === prior[0] && next[1] > prior[1])
}

export function chooseLead(width: number, available: LeadStock): { used: number; pieces: LeadStock } {
  const table: Array<LeadStock | undefined> = Array.from({ length: width + 1 })
  table[0] = [0, 0, 0]
  // Each denomination is considered once. A stock bound for one denomination cannot
  // invalidate the cheapest exact fit made from the other denominations.
  gauges.forEach((gauge, index) => {
    const previous = [...table]
    previous.forEach((base, offset) => {
      if (!base) return
      for (let count = 1; count <= available[index] && offset + gauge * count <= width; count++) {
        const size = offset + gauge * count
        const candidate: LeadStock = [...base]
        candidate[index] = count
        const prior = table[size]
        if (!prior || preferred(candidate, prior)) table[size] = candidate
      }
    })
  })
  for (let used = width; used >= 0; used--) {
    const pieces = table[used]
    if (pieces) return { used, pieces }
  }
  return { used: 0, pieces: [0, 0, 0] }
}

/**
 * 按登版顺序逐行塞铅，共享同一盘余量。每行留下完整台账：
 * 字粒宽度合计、留白、需补铅、取用片数、取铅前后盘余与残量，
 * 换一台电脑只凭这些数字即可逐行复算。
 */
export function packLines(lines: RowData[], initial: LeadStock): PackResult {
  const stock = cloneStock(initial)
  const traces: RowTrace[] = []
  let conflicts = 0
  let loose = 0
  let perfect = 0
  for (const row of [...lines].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))) {
    const body = row.widths.reduce((sum, size) => sum + size, 0)
    const gaps = row.spaces * row.gap
    const full = body + gaps
    const need = row.line - full
    const stockBefore = cloneStock(stock)
    let pieces: LeadStock = [0, 0, 0]
    let used = 0
    if (full > row.line) {
      conflicts += 1
    } else {
      const fit = chooseLead(need, stock)
      pieces = fit.pieces
      used = fit.used
      stock[0] -= pieces[0]
      stock[1] -= pieces[1]
      stock[2] -= pieces[2]
      const residual = need - used
      if (!residual) perfect += 1
      loose += residual
    }
    traces.push({
      id: row.id,
      order: row.order,
      body,
      gaps,
      full,
      need,
      pieces,
      used,
      residual: need - used,
      stockBefore,
      stockAfter: cloneStock(stock),
    })
  }
  return { initial: cloneStock(initial), final: stock, conflicts, loose, perfect, traces }
}

export type TraceCheck = { ok: boolean; field?: string; expected?: number; actual?: number; detail?: string }

/** 只凭一行的字粒宽度与台账数字复算，任何一步不符即指出具体字段。 */
export function verifyTrace(row: RowData, trace: RowTrace): TraceCheck {
  const body = row.widths.reduce((sum, size) => sum + size, 0)
  if (body !== trace.body) return { ok: false, field: '字粒宽度合计', expected: trace.body, actual: body }
  const gaps = row.spaces * row.gap
  if (gaps !== trace.gaps) return { ok: false, field: '留白合计', expected: trace.gaps, actual: gaps }
  const full = body + gaps
  if (full !== trace.full) return { ok: false, field: '行宽合计', expected: trace.full, actual: full }
  const need = row.line - full
  if (need !== trace.need) return { ok: false, field: '需补铅量', expected: trace.need, actual: need }
  if (trace.pieces.length !== 3 || trace.pieces.some(count => !Number.isSafeInteger(count) || count < 0)) {
    return { ok: false, detail: '空铅片数记录损坏。' }
  }
  for (let index = 0; index < gauges.length; index++) {
    if (trace.pieces[index] > trace.stockBefore[index]) {
      return { ok: false, field: `${gauges[index]} 点空铅取用`, expected: trace.stockBefore[index], actual: trace.pieces[index], detail: '取用超过取铅前盘余。' }
    }
  }
  const used = trace.pieces.reduce((sum, count, index) => sum + count * gauges[index], 0)
  if (used !== trace.used) return { ok: false, field: '空铅占用宽度', expected: trace.used, actual: used }
  if (need >= 0 && used > need) return { ok: false, field: '空铅占用宽度', expected: need, actual: used, detail: '塞入空铅超过需补铅量。' }
  const residual = need - used
  if (residual !== trace.residual) return { ok: false, field: '剩余松动', expected: trace.residual, actual: residual }
  for (let index = 0; index < gauges.length; index++) {
    const after = trace.stockBefore[index] - trace.pieces[index]
    if (after !== trace.stockAfter[index]) {
      return { ok: false, field: `${gauges[index]} 点盘余`, expected: trace.stockAfter[index], actual: after }
    }
  }
  return { ok: true }
}
