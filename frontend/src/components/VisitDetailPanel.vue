<template>
  <div class="visit-panel" data-testid="visit-detail-panel">
    <form class="filter-bar" data-testid="visit-detail-search" @submit.prevent="openVisit(visitForm.visitId)">
      <label class="filter-item">
        <span>到访编号</span>
        <input v-model="visitForm.visitId" data-testid="visit-id" autocomplete="off" placeholder="例如 3" />
      </label>
      <button class="btn primary" data-testid="open-visit" type="submit">打开详情</button>
    </form>

    <p v-if="message" class="notice" :class="{ 'notice-error': messageError }" data-testid="visit-message">
      {{ message }}
    </p>

    <template v-if="visit">
      <div class="visit-card" data-testid="visit-detail">
        <h4>
          到访#{{ visit.visit.id }} · {{ visit.visit['点位名称'] }} · {{ visit.visit['到访时刻'] }}
          <span class="region-tag">{{ visit.visit['观察人员'] || '未登记观察人员' }}</span>
        </h4>
        <dl>
          <dt>到访状态</dt>
          <dd data-testid="visit-status">{{ visit.visit.status }}</dd>
          <dt>到访附注</dt>
          <dd>{{ visit.visit['附注'] || '—' }}</dd>
          <dt>配对复核</dt>
          <dd data-testid="visit-paired-review">{{ visit.reviewNo || '不是生效复核的配对到访' }}</dd>
          <dt>原观察编号</dt>
          <dd data-testid="visit-observation-no">{{ visit.observationNo || '—' }}</dd>
          <dt>观察点位</dt>
          <dd>{{ visit.observation?.['点位名称'] || '—' }} · {{ visit.observation?.['观察时刻'] || '—' }}</dd>
          <dt>观察笔记</dt>
          <dd>{{ visit.observation?.['观察笔记'] || '—' }}</dd>
          <dt>现场说明</dt>
          <dd class="multiline" data-testid="visit-field-note">{{ visit.observation?.['现场说明'] || '—' }}</dd>
        </dl>

        <form class="supplement-form" data-testid="supplement-form" @submit.prevent="submitSupplement">
          <label class="create-field">
            <span>补记说明</span>
            <textarea
              v-model="visitForm.text"
              data-testid="supplement-text"
              rows="3"
              placeholder="记录这次到访补充的现场情况"
            ></textarea>
          </label>
          <label class="create-field">
            <span>补记人</span>
            <input v-model="visitForm.author" data-testid="supplement-author" autocomplete="off" />
          </label>
          <button class="btn primary" data-testid="submit-supplement" type="submit" :disabled="supplementing">
            {{ supplementing ? '提交中…' : '提交补记' }}
          </button>
        </form>

        <div v-if="visit.supplements.length" class="supplement-list">
          <h5>已提交的补记</h5>
          <ul>
            <li v-for="note in visit.supplements" :key="String(note.id)" :data-testid="`supplement-${note.id}`">
              {{ note['补记说明'] }}
              <small> · {{ note['记录人员'] }} · 原观察 {{ note['原观察编号'] }} · 复核 {{ note['复核编号'] }}</small>
            </li>
          </ul>
        </div>
      </div>
    </template>
    <p v-else-if="loaded" class="empty-state" data-testid="visit-empty">按到访编号打开详情。</p>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'

import {
  getVisitDetail,
  submitSupplement as submitSupplementAction,
  type VisitDetail,
} from '@/api/pending-review-service'

const props = defineProps<{ initialVisitId?: string }>()

const visitForm = ref({ visitId: '', text: '', author: '值班员' })
const visit = ref<VisitDetail | null>(null)
const message = ref('')
const messageError = ref(false)
const supplementing = ref(false)
const loaded = ref(false)

function openVisit(value: string | number) {
  const id = Number(value)
  message.value = ''
  if (!Number.isFinite(id) || id <= 0) {
    message.value = '请填写有效的到访编号'
    messageError.value = true
    visit.value = null
    return
  }
  visitForm.value.visitId = String(id)
  visit.value = getVisitDetail(id)
  loaded.value = true
  if (!visit.value) {
    message.value = `没有找到编号为 ${id} 的到访`
    messageError.value = true
  }
}

async function submitSupplement() {
  supplementing.value = true
  message.value = ''
  const id = visit.value?.visit.id ?? Number(visitForm.value.visitId)
  try {
    const result = submitSupplementAction({
      visitId: id,
      text: visitForm.value.text,
      author: visitForm.value.author,
    })
    message.value = result.message
    messageError.value = !result.ok
    if (result.ok) visitForm.value.text = ''
  } finally {
    supplementing.value = false
    visit.value = getVisitDetail(id)
  }
}

watch(
  () => props.initialVisitId,
  (value) => {
    if (value) openVisit(value)
  },
  { immediate: true },
)

defineExpose({ reload: () => visit.value && openVisit(visit.value.visit.id) })
</script>

<style scoped>
.visit-card { background: #fff; border: 1px solid var(--border); border-radius: 10px; padding: 16px; }
.visit-card h4 { margin: 0 0 12px; }
.visit-card dl { display: grid; grid-template-columns: 110px 1fr; gap: 6px 12px; margin: 0 0 14px; }
.visit-card dt { color: var(--muted); font-size: 12px; }
.visit-card dd { margin: 0; font-size: 13px; }
.multiline { white-space: pre-wrap; }
.region-tag { display: inline-block; margin-left: 6px; background: #e6ede7; color: #344e40; border-radius: 999px; padding: 0 8px; font-size: 11px; }
.notice { padding: 10px 12px; border-radius: 8px; background: #eef6ee; color: #1d5a3c; border: 1px solid #cfe4d3; }
.notice-error { background: #fdf1f0; color: #a22b28; border-color: #f2d3d1; }
.supplement-form { border-top: 1px solid var(--border); padding-top: 12px; }
.supplement-list h5 { margin: 12px 0 6px; }
.supplement-list li { margin: 4px 0; font-size: 13px; }
</style>
