export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone; color?: string; filled?: boolean }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }

// 计划角类别：抽样网格、运动分段边界、速度峰值、加速度峰值
export type AngleKind = 'grid' | 'boundary' | 'velocity-peak' | 'acceleration-peak'
// 确认口径：实测（量点 1:1 命中）、推断（两侧相邻量点插值）、待补（现有量点无法确认）
export type ConfirmationStatus = 'measured' | 'inferred' | 'pending'

export type AngleAnchor = { id: string; name: string; angle: number; lift: number; deviation: number }
export type AngleInference = {
  method: 'adjacent-cycloid'
  left: AngleAnchor
  right: AngleAnchor
  // 摆线规律在该角的插值升程（课件运动规律）
  estimate: number
  // 两侧读数线性弦插值的对照值
  linearEstimate: number
  // 相邻点相对摆线规律的最大升程差
  anchorMaxDeviation: number
  tolerance: number
  withinTolerance: boolean
}

export type PlannedAngle = {
  angle: number
  angleText: string
  kinds: AngleKind[]
  kindLabels: string[]
  status: ConfirmationStatus
  expectedLift: number
  measuredLift?: number
  deviation?: number
  liftOk?: boolean
  angleDelta?: number
  sourceItemId?: string
  sourceItemName?: string
  inference?: AngleInference
  note: string
}

export type AngleCoverageSummary = {
  total: number
  measured: number
  inferred: number
  pending: number
  pendingAngles: number[]
}

export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot; anglePlan: PlannedAngle[]; coverage: AngleCoverageSummary }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = {
  id: string
  at: string
  scenario: string
  parameters: Parameters
  inputs: string[]
  // 本次演算实际选用的记录 id（旧快照可能没有）
  inputIds?: string[]
  // 演算时整站记录内容指纹，用于判断补录/修改后旧交接是否失效
  itemsFingerprint?: string
  result: Result
}
export type Handoff = { runId: string; at: string; note: string }
export type State = { items: Item[]; runs: Snapshot[]; handoffs: Handoff[]; role: Role }
