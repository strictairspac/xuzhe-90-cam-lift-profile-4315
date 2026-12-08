import type { Handoff, Snapshot } from './types'
import { meta } from './workspace'
import { peakConfirmations, pendingAnglesOf } from './handoff'

export function exportHandoff(run: Snapshot, handoff?: Handoff) {
  // run 与 handoff 是签发时冻结的快照：补录后旧交接即使在界面上标记失效，
  // 导出的仍是原签发内容；peakAngles/pendingAngles 仅从该冻结结果派生。
  const payload = {
    workspace: meta.title,
    exportedAt: new Date().toISOString(),
    run,
    handoff: handoff ?? null,
    coverage: run.result.coverage ?? null,
    peakAngles: peakConfirmations(run),
    pendingAngles: pendingAnglesOf(run),
  }
  const text = JSON.stringify(payload, null, 2)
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
