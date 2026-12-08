import type { Handoff, Item, PlannedAngle, Snapshot } from './types'

// 对整站量点内容做稳定指纹：补录、编辑、删除都会改变指纹，
// 从而让签发于旧演算的交接凭证被识别为失效（凭证文件本身仍冻结在旧快照）。
export function fingerprintItems(items: Item[]): string {
  const rows = items.map(item => [
    item.id,
    item.name.trim(),
    item.group.trim(),
    item.note,
    String(item.values.angle ?? ''),
    String(item.values.lift ?? ''),
  ])
  rows.sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'zh-CN'))
  return JSON.stringify(rows)
}

export type HandoffState = 'valid' | 'stale' | 'missing'

export function handoffState(handoff: Handoff, run: Snapshot | undefined, items: Item[]): HandoffState {
  if (!run) return 'missing'
  if (run.itemsFingerprint) {
    return run.itemsFingerprint === fingerprintItems(items) ? 'valid' : 'stale'
  }
  // 兼容升级前保存的旧快照：没有指纹时按有效历史凭证处理。
  return 'valid'
}

export const confirmationLabel: Record<PlannedAngle['status'], string> = {
  measured: '实测',
  inferred: '推断',
  pending: '待补',
}

// 交接凭证与导出 JSON 共用的峰值角清单：每个峰值角必须注明实测或推断。
export function peakConfirmations(run: Snapshot) {
  return (run.result.anglePlan ?? [])
    .filter(angle => angle.kinds.some(kind => kind === 'velocity-peak' || kind === 'acceleration-peak'))
    .map(angle => ({
      angle: angle.angle,
      angleText: angle.angleText + '°',
      peakKinds: angle.kindLabels.filter(label => label === '速度峰值' || label === '加速度峰值'),
      confirmation: confirmationLabel[angle.status],
      status: angle.status,
      source: angle.status === 'measured' ? (angle.sourceItemName ?? null) : angle.status === 'inferred' ? '两侧相邻量点插值' : null,
      note: angle.note,
    }))
}

export function pendingAnglesOf(run: Snapshot) {
  return (run.result.anglePlan ?? [])
    .filter(angle => angle.status === 'pending')
    .map(angle => ({ angle: angle.angle, angleText: angle.angleText + '°', note: angle.note }))
}
