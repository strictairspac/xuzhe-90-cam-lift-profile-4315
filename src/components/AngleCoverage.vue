<script setup lang="ts">
import { computed } from 'vue'
import type { PlannedAngle } from '../core/types'
import { confirmationLabel } from '../core/handoff'

const props = defineProps<{ plan: PlannedAngle[] }>()

const peaks = computed(() => props.plan.filter(angle =>
  angle.kinds.some(kind => kind === 'velocity-peak' || kind === 'acceleration-peak')))
const counts = computed(() => ({
  measured: props.plan.filter(angle => angle.status === 'measured').length,
  inferred: props.plan.filter(angle => angle.status === 'inferred').length,
  pending: props.plan.filter(angle => angle.status === 'pending').length,
}))
const pendingText = computed(() => props.plan
  .filter(angle => angle.status === 'pending')
  .map(angle => angle.angleText + '°').join('、'))
function peakKindText(angle: PlannedAngle) {
  return angle.kindLabels.filter(label => label === '速度峰值' || label === '加速度峰值').join(' · ')
}
</script>

<template>
  <section class="panel angle-coverage" data-testid="angle-coverage">
    <h2>计划角覆盖：网格 · 边界 · 峰值角</h2>
    <div class="coverage-summary" aria-label="确认口径统计">
      <span class="coverage-chip measured" data-testid="count-measured">实测 {{ counts.measured }}</span>
      <span class="coverage-chip inferred" data-testid="count-inferred">推断 {{ counts.inferred }}</span>
      <span class="coverage-chip pending" data-testid="count-pending">待补 {{ counts.pending }}</span>
      <span class="coverage-total">共 {{ plan.length }} 个计划角（同位角合并）</span>
    </div>

    <div class="peak-board" data-testid="peak-board">
      <h3>峰值角确认清单（交接逐个注明）</h3>
      <ul class="peak-list">
        <li v-for="angle in peaks" :key="'peak-' + angle.angleText" class="peak-row"
          :data-angle="angle.angleText" :data-confirmation="angle.status" data-testid="peak-row">
          <span class="peak-angle">{{ angle.angleText }}°</span>
          <span class="peak-kind">{{ peakKindText(angle) }}</span>
          <span class="confirm-badge" :data-status="angle.status">{{ confirmationLabel[angle.status] }}</span>
          <small class="peak-source">
            <template v-if="angle.status === 'measured'">量点：{{ angle.sourceItemName }}</template>
            <template v-else-if="angle.status === 'inferred'">相邻点插值：{{ angle.inference?.left.name }} / {{ angle.inference?.right.name }}</template>
            <template v-else>现有量点无法确认</template>
          </small>
        </li>
      </ul>
    </div>

    <div class="table-scroll">
      <table class="coverage-table" aria-label="计划角逐项确认">
        <thead><tr><th scope="col" class="coverage-col-angle">计划角</th><th scope="col" class="coverage-col-kind">类别</th><th scope="col" class="coverage-col-status">确认口径</th><th scope="col">确认依据</th></tr></thead>
        <tbody>
          <tr v-for="angle in plan" :key="angle.angleText" class="coverage-row"
            :data-angle="angle.angleText" :data-status="angle.status">
            <th scope="row" class="angle-cell">{{ angle.angleText }}°</th>
            <td><span v-for="label in angle.kindLabels" :key="label" class="kind-tag">{{ label }}</span></td>
            <td><span class="confirm-badge" :data-status="angle.status">{{ confirmationLabel[angle.status] }}</span></td>
            <td class="evidence-cell">{{ angle.note }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <p class="pending-line" data-testid="pending-angles">
      待补角度：<strong :class="{ 'is-empty': !pendingText }">{{ pendingText || '无——现有量点已直接或经插值确认全部计划角' }}</strong>
    </p>
    <p class="rule-note">口径：一个量点只能确认一个计划角（按角差最近优先做 1:1 分配）；推断由圆周两侧相邻量点按课件摆线规律插值并核对升程限差，不占用量点的确认名额；待补角度只保留现有量点确实无法确认的角，相同输入与参数重跑结果保持一致。</p>
  </section>
</template>
