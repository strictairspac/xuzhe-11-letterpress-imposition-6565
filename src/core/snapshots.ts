import { buildRows, evaluate } from '../domain/analysis'
import { buildManifest } from './manifest'
import type { Item, Parameters, Snapshot } from './types'

export function createSnapshot(items: Item[], values: Parameters, scenario: string): Snapshot {
  const inputs = items.map(item => item.name + ' · ' + item.id)
  const parameters = { ...values }
  const result = evaluate(items, parameters)
  const { rows } = buildRows(items, parameters)
  const plate = String(parameters.plate ?? '').trim() || scenario
  const manifest = rows.length ? buildManifest(plate, parameters, rows, result.trace) : undefined
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    scenario, parameters, inputs, result, manifest,
  }
}
