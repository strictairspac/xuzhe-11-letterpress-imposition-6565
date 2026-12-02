export type LeadStock = [number, number, number]

export const gauges = [8, 5, 3] as const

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
