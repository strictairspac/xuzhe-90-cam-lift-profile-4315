import type { AngleKind, Finding, Item, Parameters, PlannedAngle, PlotBlock, PlotPath, Result } from '../core/types'

const epsilon = 1e-8
const round = (value: number) => Number(value.toFixed(3))
// 计划角展示与合并键：保留到 0.001°，避免浮点步长产生 30.000000000000004 之类的键
const angleKey = (angle: number) => Math.round(angle * 1000)
export function formatAngle(angle: number): string {
  return String(Number(angle.toFixed(3)))
}

const KIND_LABELS: Record<AngleKind, string> = {
  grid: '网格',
  boundary: '边界',
  'velocity-peak': '速度峰值',
  'acceleration-peak': '加速度峰值',
}
// 类别展示顺序：网格、边界、速度峰值、加速度峰值
const KIND_ORDER: AngleKind[] = ['grid', 'boundary', 'velocity-peak', 'acceleration-peak']

type Segment = { start: number; end: number; height: number; direction: number }
type Motion = { displacement: number; velocity: number; acceleration: number }

function motion(angle: number, h: number, rise: number, dwell: number, fall: number, rpm: number): Motion {
  const top = rise + dwell
  const bottom = top + fall
  const velocity = rpm * 6
  if (angle >= bottom) return { displacement: 0, velocity: 0, acceleration: 0 }
  if (angle >= rise && angle < top) return { displacement: h, velocity: 0, acceleration: 0 }
  const rising = angle < rise
  const duration = (rising ? rise : fall) / velocity
  const u = rising ? angle / rise : (angle - top) / fall
  const direction = rising ? 1 : -1
  const start = rising ? 0 : h
  const phase = 2 * Math.PI * u
  return {
    displacement: start + direction * h * (u - Math.sin(phase) / (2 * Math.PI)),
    velocity: direction * h * (1 - Math.cos(phase)) / duration,
    acceleration: direction * h * Math.sin(phase) * 2 * Math.PI / duration ** 2,
  }
}

function angleDistance(a: number, b: number): number {
  const difference = Math.abs(a - b)
  return Math.min(difference, 360 - difference)
}

type AcceptedItem = { item: Item; angle: number; lift: number }

type RegistryEntry = { angle: number; kinds: Set<AngleKind> }

// 相邻两侧量点括号（沿圆周展开，处理 300°→0° 跨零）
function adjacentBrackets(theta: number, accepted: AcceptedItem[]) {
  const sorted = [...accepted].sort((a, b) => a.angle - b.angle || a.item.id.localeCompare(b.item.id))
  const n = sorted.length
  if (n < 2) return undefined
  const extended: { coord: number; index: number }[] = []
  for (let rep = 0; rep < 2; rep += 1) {
    sorted.forEach((point, index) => extended.push({ coord: point.angle + rep * 360, index }))
  }
  const intervalFor = (t: number) => {
    let lo: { coord: number; index: number } | undefined
    let hi: { coord: number; index: number } | undefined
    for (const node of extended) {
      if (node.coord <= t + epsilon) lo = node
      if (node.coord >= t - epsilon && !hi) hi = node
    }
    return { lo, hi }
  }
  const usable = (lo?: { coord: number; index: number }, hi?: { coord: number; index: number }, t?: number) =>
    Boolean(lo && hi && t !== undefined && lo.index !== hi.index && hi.coord - lo.coord > epsilon
      && lo.coord <= t + epsilon && hi.coord >= t - epsilon)
  // 优先在 0..360 坐标系取区间；θ 落在切缝附近时把目标角展开到 360..720 再取
  let t = theta
  let interval = intervalFor(t)
  if (!usable(interval.lo, interval.hi, t)) {
    t = theta + 360
    interval = intervalFor(t)
  }
  const { lo, hi } = interval
  if (!usable(lo, hi, t)) return undefined
  const left = sorted[lo!.index]
  const right = sorted[hi!.index]
  const fraction = (t - lo!.coord) / (hi!.coord - lo!.coord)
  return { left, right, fraction }
}

export function evaluate(items: Item[], p: Parameters): Result {
  const h = Number(p.lift)
  const rise = Number(p.rise)
  const dwell = Number(p.dwell)
  const fall = Number(p.fall)
  const rpm = Number(p.rpm)
  const step = Number(p.step)
  const angleTolerance = Number(p.angleTolerance)
  const liftTolerance = Number(p.liftTolerance)
  const plot: Result['plot'] = { title: '一圈运动曲线与实测采样', unit: 'mm', variant: 'line', marks: [] }
  const emptyCoverage = { total: 0, measured: 0, inferred: 0, pending: 0, pendingAngles: [] }
  if (!(Number.isFinite(h + rise + dwell + fall + rpm + step + angleTolerance + liftTolerance)
     && h > 0 && rise > 0 && fall > 0 && dwell >= 0 && rise + dwell + fall <= 360
     && rpm > 0 && step >= 1 && angleTolerance >= 0 && angleTolerance <= 180 && liftTolerance >= 0)) {
    return { headline: '请核对运动段参数', summary: '升程和回程角必须大于零，三段总角度不能超出一圈。转速为正，抽样步长至少 1°，两项容差须非负。', metrics: [], findings: [], plot, anglePlan: [], coverage: emptyCoverage }
  }

  const top = rise + dwell
  const bottom = top + fall
  const profiles: Segment[] = [
    { start: 0, end: rise, height: h, direction: 1 },
    { start: top, end: bottom, height: h, direction: -1 },
  ]

  // —— 统一计划角登记：抽样网格 + 分段边界 + 速度/加速度峰值，同位角合并为一个计划角 ——
  const registry = new Map<number, RegistryEntry>()
  const addAngle = (rawAngle: number, kind: AngleKind) => {
    const normalized = ((rawAngle % 360) + 360) % 360
    const angle = round(normalized)
    const key = angleKey(angle)
    const entry = registry.get(key) ?? { angle, kinds: new Set<AngleKind>() }
    entry.kinds.add(kind)
    registry.set(key, entry)
  }
  for (let k = 0; ; k += 1) {
    const angle = round(k * step)
    if (angle >= 360 - epsilon) break
    addAngle(angle, 'grid')
  }
  for (const boundary of [0, rise, top, bottom]) addAngle(boundary, 'boundary')
  for (const segment of profiles) {
    const span = segment.end - segment.start
    addAngle(segment.start + span / 2, 'velocity-peak')          // 摆线 u=1/2：速度峰值
    addAngle(segment.start + span / 4, 'acceleration-peak')      // 摆线 u=1/4：加速度峰值
    addAngle(segment.start + (3 * span) / 4, 'acceleration-peak') // 摆线 u=3/4：加速度峰值
  }
  const planned = [...registry.values()].sort((a, b) => a.angle - b.angle)

  const accepted: AcceptedItem[] = items.filter(item => {
    const angle = Number(item.values.angle)
    const lift = Number(item.values.lift)
    return Number.isFinite(angle + lift) && angle >= 0 && angle <= 360 && lift >= 0
  }).map(item => ({ item, angle: Number(item.values.angle), lift: Number(item.values.lift) }))

  // —— 实测确认：量点与计划角按角差配对，全局贪心最近优先，一个量点至多确认一个计划角 ——
  type Pair = { planIndex: number; itemIndex: number; distance: number }
  const pairs: Pair[] = []
  planned.forEach((entry, planIndex) => {
    accepted.forEach((point, itemIndex) => {
      const distance = angleDistance(entry.angle, point.angle)
      if (distance <= angleTolerance + epsilon) pairs.push({ planIndex, itemIndex, distance })
    })
  })
  pairs.sort((a, b) => a.distance - b.distance
    || planned[a.planIndex].angle - planned[b.planIndex].angle
    || accepted[a.itemIndex].item.id.localeCompare(accepted[b.itemIndex].item.id))
  const assignedPlan = new Map<number, number>()
  const assignedItem = new Set<number>()
  for (const pair of pairs) {
    if (assignedPlan.has(pair.planIndex) || assignedItem.has(pair.itemIndex)) continue
    assignedPlan.set(pair.planIndex, pair.itemIndex)
    assignedItem.add(pair.itemIndex)
  }

  const plan: PlannedAngle[] = planned.map((entry, planIndex) => {
    const kinds = KIND_ORDER.filter(kind => entry.kinds.has(kind))
    const kindLabels = kinds.map(kind => KIND_LABELS[kind])
    const expectedLift = round(motion(entry.angle, h, rise, dwell, fall, rpm).displacement)
    const assignedItemIndex = assignedPlan.get(planIndex)

    if (assignedItemIndex !== undefined) {
      const point = accepted[assignedItemIndex]
      const expected = motion(entry.angle, h, rise, dwell, fall, rpm)
      const deviation = point.lift - expected.displacement
      const liftOk = Math.abs(deviation) <= liftTolerance + epsilon
      const delta = angleDistance(entry.angle, point.angle)
      return {
        angle: entry.angle, angleText: formatAngle(entry.angle), kinds, kindLabels,
        status: 'measured', expectedLift: round(expected.displacement),
        measuredLift: round(point.lift), deviation: round(deviation), liftOk, angleDelta: round(delta),
        sourceItemId: point.item.id, sourceItemName: point.item.name,
        note: `量点「${point.item.name}」（${point.item.id}）实测角 ${formatAngle(point.angle)}°，与计划角差 ${formatAngle(delta)}°；升程 ${round(point.lift)} mm，理论 ${round(expected.displacement)} mm，差值 ${round(deviation)} mm，${liftOk ? `在 ±${liftTolerance} mm 限差内` : `超出 ±${liftTolerance} mm 限差`}。`,
      }
    }

    // —— 推断确认：取圆周上两侧相邻量点，用摆线规律插值并核对相邻点限差；推断不占用量点名额 ——
    const bracket = adjacentBrackets(entry.angle, accepted)
    if (!bracket) {
      return {
        angle: entry.angle, angleText: formatAngle(entry.angle), kinds, kindLabels,
        status: 'pending', expectedLift,
        note: `没有量盘角落入 ±${angleTolerance}°，且有效量点不足两个，无法取得两侧相邻点插值；现有量点无法确认该角，需补采。`,
      }
    }
    const { left, right, fraction } = bracket
    const leftTheory = motion(left.angle, h, rise, dwell, fall, rpm).displacement
    const rightTheory = motion(right.angle, h, rise, dwell, fall, rpm).displacement
    const leftDeviation = left.lift - leftTheory
    const rightDeviation = right.lift - rightTheory
    const linearEstimate = left.lift + (right.lift - left.lift) * fraction
    const chordTheory = leftTheory + (rightTheory - leftTheory) * fraction
    const chordError = linearEstimate - chordTheory
    const anchorMaxDeviation = Math.max(Math.abs(leftDeviation), Math.abs(rightDeviation))
    const withinTolerance = anchorMaxDeviation <= liftTolerance + epsilon && Math.abs(chordError) <= liftTolerance + epsilon
    const inference = {
      method: 'adjacent-cycloid' as const,
      left: { id: left.item.id, name: left.item.name, angle: round(left.angle), lift: round(left.lift), deviation: round(leftDeviation) },
      right: { id: right.item.id, name: right.item.name, angle: round(right.angle), lift: round(right.lift), deviation: round(rightDeviation) },
      estimate: expectedLift,
      linearEstimate: round(linearEstimate),
      anchorMaxDeviation: round(anchorMaxDeviation),
      tolerance: liftTolerance,
      withinTolerance,
    }
    if (!withinTolerance) {
      return {
        angle: entry.angle, angleText: formatAngle(entry.angle), kinds, kindLabels,
        status: 'pending', expectedLift, inference,
        note: `没有量盘角落入 ±${angleTolerance}°；两侧相邻点「${left.item.name}」（${formatAngle(left.angle)}°）与「${right.item.name}」（${formatAngle(right.angle)}°）的读数偏差最大 ${round(anchorMaxDeviation)} mm，超出 ±${liftTolerance} mm 限差，插值推断不可信；现有量点无法确认该角，需补采。`,
      }
    }
    const peakText = kindLabels.filter(label => label.includes('峰值')).join('/') || '网格角'
    return {
      angle: entry.angle, angleText: formatAngle(entry.angle), kinds, kindLabels,
      status: 'inferred', expectedLift, inference,
      note: `${peakText}无直接量点命中。两侧相邻量点「${left.item.name}」（${formatAngle(left.angle)}°，${round(left.lift)} mm）与「${right.item.name}」（${formatAngle(right.angle)}°，${round(right.lift)} mm）相对摆线规律的偏差分别为 ${round(leftDeviation)}、${round(rightDeviation)} mm，均在 ±${liftTolerance} mm 限差内；按课件摆线规律插值，${formatAngle(entry.angle)}° 预期升程 ${expectedLift} mm，口径记为推断（不占用量点确认名额）。`,
    }
  })

  const measuredAngles = plan.filter(angle => angle.status === 'measured')
  const inferredAngles = plan.filter(angle => angle.status === 'inferred')
  const pendingAngles = plan.filter(angle => angle.status === 'pending')
  const coverage = {
    total: plan.length,
    measured: measuredAngles.length,
    inferred: inferredAngles.length,
    pending: pendingAngles.length,
    pendingAngles: pendingAngles.map(angle => angle.angle),
  }

  const findings: Finding[] = []
  for (const angle of pendingAngles) {
    findings.push({
      id: 'sample-' + angle.angleText,
      title: `补采 ${angle.angleText}°`,
      value: '待补',
      detail: `${angle.note} 预期 ${angle.expectedLift} mm。`,
      tone: 'warn',
    })
  }
  for (const angle of inferredAngles) {
    const peakLabels = angle.kindLabels.filter(label => label.includes('峰值'))
    const title = peakLabels.length ? `${peakLabels.join('/')} ${angle.angleText}° · 推断` : `计划角 ${angle.angleText}° · 推断`
    findings.push({ id: 'infer-' + angle.angleText, title, value: '推断', detail: angle.note, tone: 'neutral' })
  }

  let inaccurate = 0
  let maxDeviation = 0
  for (const point of accepted) {
    const { item, angle, lift } = point
    const expected = motion(angle, h, rise, dwell, fall, rpm)
    const deviation = lift - expected.displacement
    maxDeviation = Math.max(maxDeviation, Math.abs(deviation))
    const ok = Math.abs(deviation) <= liftTolerance + epsilon
    if (!ok) inaccurate++
    findings.push({
      id: item.id, title: item.name, value: `差值 ${round(deviation)} mm`,
      detail: `${formatAngle(angle)}° 理论升程 ${round(expected.displacement)} mm。速度 ${round(expected.velocity)} mm/s，加速度 ${round(expected.acceleration)} mm/s²。`,
      tone: ok ? 'good' : 'warn',
    })
    plot.marks.push({ label: item.name, value: lift, limit: expected.displacement })
  }
  const validIds = new Set(accepted.map(point => point.item.id))
  for (const item of items.filter(item => !validIds.has(item.id))) findings.push({
    id: item.id, title: item.name, value: '量点待复核', detail: '观测角度须在 0 至 360°、升程读数须为非负数。', tone: 'warn',
  })
  const invalidCount = items.length - accepted.length
  const duration = Math.min(...profiles.map(profile => (profile.end - profile.start) / (rpm * 6)))
  const vmax = 2 * h / duration
  const amax = 2 * Math.PI * h / duration ** 2

  const scale = Math.max(1, h, ...accepted.map(point => point.lift))
  const x = (angle: number) => 9 + angle
  const y = (reading: number) => 110 - 100 * reading / scale
  const paths: PlotPath[] = [{ points: Array.from({ length: 361 }, (_, angle) => [x(angle), y(motion(angle, h, rise, dwell, fall, rpm).displacement)]), tone: 'good' }]
  const blocks: PlotBlock[] = [
    ...accepted.map(point => ({
      x: x(point.angle) - 1.5, y: y(point.lift) - 1.5, height: 3, width: 3,
      tone: Math.abs(point.lift - motion(point.angle, h, rise, dwell, fall, rpm).displacement) > liftTolerance + epsilon ? 'warn' : 'neutral',
    } as PlotBlock)),
    ...pendingAngles.map(angle => ({ x: x(angle.angle) - 1, y: 112, width: 2, height: 8, tone: 'warn', label: `待补 ${angle.angleText}°` } as PlotBlock)),
    ...inferredAngles.map(angle => ({ x: x(angle.angle) - 1, y: 113, width: 2, height: 7, tone: 'neutral', label: `推断 ${angle.angleText}°` } as PlotBlock)),
  ]

  let headline: string
  if (!accepted.length) headline = '等待有效读盘采样'
  else if (pendingAngles.length) headline = `需要补采 ${pendingAngles.length} 个角度`
  else if (inaccurate || invalidCount) headline = '角度覆盖齐备，读数需复核'
  else if (inferredAngles.length === 0) headline = '整圈采样与教案吻合'
  else headline = `计划角全部确认：${measuredAngles.length} 实测 · ${inferredAngles.length} 推断`

  return {
    headline,
    summary: `一圈按 ${rpm} rpm 匀速演示。计划角统一覆盖抽样网格、运动分段边界与速度/加速度峰值；实测按「一个量点确认一个计划角」1:1 分配，无直接量点但两侧相邻点插值在限差内的峰值角记为推断，其余角度列入待补。`,
    metrics: [
      { label: '计划角度确认', value: `${coverage.measured + coverage.inferred} / ${coverage.total}`, detail: `网格、边界与峰值角合计；实测 ${coverage.measured}（一点一角），推断 ${coverage.inferred}（相邻插值不占名额），待补 ${coverage.pending}` },
      { label: '最大速度绝对值', value: `${round(vmax)} mm/s`, detail: '短运动段的摆线半程速度峰值（60°/240°）' },
      { label: '峰值加速度绝对值', value: `${round(amax)} mm/s²`, detail: '短运动段的四分一程与四分三程（30°/90°/210°/270°）' },
      { label: '最大升程绝对差', value: accepted.length ? `${round(maxDeviation)} mm` : '—', detail: `${inaccurate} 笔超出 ±${liftTolerance} mm` },
    ],
    findings,
    plot: { ...plot, layout: { width: 378, height: 124, paths, blocks } },
    anglePlan: plan,
    coverage,
  }
}
