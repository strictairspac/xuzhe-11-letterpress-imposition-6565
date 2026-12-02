import type { Handoff, Snapshot } from './types'
import { meta } from './workspace'

export const CREDENTIAL_FORMAT = 'lockplate-credential/2'

export function exportHandoff(run: Snapshot, handoff?: Handoff) {
  const text = JSON.stringify({
    format: CREDENTIAL_FORMAT,
    workspace: meta.title,
    run,
    handoff: handoff ?? null,
  }, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: meta.slug + '-' + run.id.slice(0, 8) + '.json',
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
