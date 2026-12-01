<template>
  <section class="page pending-review" data-module="pending-review">
    <header class="page-head">
      <div>
        <h2>待复核</h2>
        <p class="page-desc">
          手机端保存的本机观察带到工作台：复核员只填原观察编号，工作台按点位与观察时刻从仍有效的到访里自动配对，
          不需要先点选某一笔到访。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn" data-testid="import-context" type="button" @click="importLocalContext">
          带入本机观察
        </button>
        <button class="btn ghost" data-testid="import-file" type="button" @click="pickFile">
          从文件带入
        </button>
        <button class="btn ghost" data-testid="import-sample" type="button" @click="importSample">
          带入示例观察
        </button>
        <button class="btn ghost" data-testid="refresh-queue" type="button" @click="reload">
          刷新队列
        </button>
      </div>
    </header>

    <input
      ref="fileInput"
      class="visually-hidden"
      data-testid="import-file-input"
      type="file"
      accept="application/json,.json"
      @change="importFile"
    />

    <div class="stat-row">
      <article v-for="item in statCards" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p v-if="message" class="notice" :class="{ 'notice-error': messageError }" data-testid="queue-message">
      {{ message }}
    </p>

    <form class="filter-bar" data-testid="submit-form" @submit.prevent="submitReview">
      <label class="filter-item">
        <span>原观察编号</span>
        <input
          v-model="form.observationNo"
          data-testid="review-observation-no"
          placeholder="例如 OBS-0801"
          autocomplete="off"
        />
      </label>
      <label class="filter-item">
        <span>复核人员</span>
        <input v-model="form.reviewer" data-testid="review-reviewer" autocomplete="off" placeholder="复核人姓名" />
      </label>
      <label class="filter-item filter-wide">
        <span>修订说明</span>
        <input v-model="form.note" data-testid="review-note" autocomplete="off" placeholder="可留空，默认按配对到访完成复核" />
      </label>
      <button class="btn primary" data-testid="submit-review" type="submit" :disabled="submitting">
        {{ submitting ? '提交中…' : '完成复核' }}
      </button>
      <button class="btn ghost" type="button" @click="clearForm">清空</button>
    </form>

    <p v-if="lastResult" class="notice" data-testid="review-result">
      {{ lastResult.message }}
    </p>

    <h3 class="section-title">复核队列</h3>
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>观察编号</th>
            <th>点位 · 区域</th>
            <th>观察时刻</th>
            <th>记录人</th>
            <th>队列状态</th>
            <th>配对到访</th>
            <th>复核编号</th>
            <th>候选到访</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="item in queue.items"
            :key="item.observationNo"
            :data-testid="`queue-row-${item.observationNo}`"
            :data-state="item.state"
          >
            <td>
              <button class="link" type="button" :data-testid="`fill-${item.observationNo}`" @click="fillObservation(item)">
                {{ item.observationNo }}
              </button>
            </td>
            <td>{{ item.pointName }}<span class="region-tag">{{ item.regionName || '未标区域' }}</span></td>
            <td>{{ item.observedAt || '—' }}</td>
            <td>{{ item.observation['记录人'] || '—' }}</td>
            <td>
              <span class="state-badge" :class="stateClass(item.state)" :data-testid="`state-${item.observationNo}`">
                {{ item.state }}
                <template v-if="item.state === '已完成'">（{{ item.reviewNo }}）</template>
              </span>
              <small v-if="item.supplementCount" class="state-hint">补记 {{ item.supplementCount }} 条</small>
            </td>
            <td>
              <template v-if="item.pairedVisit">
                <span data-testid="paired-visit">到访#{{ item.pairedVisit.id }} {{ item.pairedVisit['到访时刻'] }}</span>
                <small>· {{ item.pairedVisit['观察人员'] }}</small>
              </template>
              <template v-else-if="item.pairedSnapshot">
                <span class="stale-text" data-testid="paired-snapshot">原配对：{{ item.pairedSnapshot }}</span>
              </template>
              <template v-else>—</template>
            </td>
            <td>
              <template v-if="item.reviewNo">{{ item.reviewNo }}</template>
              <template v-else>—</template>
            </td>
            <td>
              <ul v-if="item.candidates.length" class="candidate-list" :data-testid="`candidates-${item.observationNo}`">
                <li v-for="candidate in item.candidates" :key="candidate.id">
                  <span :data-testid="`candidate-${item.observationNo}-${candidate.id}`">
                    到访#{{ candidate.id }} {{ candidate.time }} · {{ candidate.observer }}
                  </span>
                  <small>（{{ candidate.status }}，差 {{ Math.round(candidate.diffMinutes) }} 分钟）</small>
                  <span v-if="candidate.paired" class="pair-mark">已配对</span>
                <span
                    v-if="candidate.id === item.suggested?.id"
                    class="suggest-mark"
                    :data-testid="`suggested-${item.observationNo}`"
                  >建议</span>
                </li>
              </ul>
              <span v-else class="stale-text">无可用到访</span>
            </td>
            <td class="row-actions">
              <button
                class="link"
                type="button"
                :data-testid="`submit-${item.observationNo}`"
                :disabled="submitting"
                @click="submitFor(item.observationNo)"
              >
                完成复核
              </button>
              <a
                v-if="item.pairedVisit"
                class="link"
                :data-testid="`visit-detail-${item.observationNo}`"
                :href="`/pending-review?visit=${item.pairedVisit.id}`"
                @click.prevent="openVisitDetail(String(item.pairedVisit.id))"
              >到访详情</a>
            </td>
          </tr>
          <tr v-if="!queue.items.length">
            <td colspan="9" class="empty-state">
              还没有待复核的本机观察，可以「带入本机观察」或「从文件带入」。
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <details class="history-block" data-testid="review-history" open>
      <summary>复核来源与历史</summary>
      <div class="table-scroll">
        <table class="data-table">
        <thead>
          <tr>
            <th>复核编号</th>
            <th>原观察编号</th>
            <th>状态</th>
            <th>配对到访</th>
            <th>配对快照</th>
            <th>候选快照</th>
            <th>复核时刻</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="entry in reviewHistory" :key="String(entry.review.id)" :data-testid="`history-${entry.reviewNo}`">
            <td>{{ entry.reviewNo }}</td>
            <td>{{ entry.observationNo }}</td>
            <td>{{ entry.status }}</td>
            <td>{{ entry.pairedVisitId ? `到访#${entry.pairedVisitId}` : '—' }}</td>
            <td>{{ entry.pairedSnapshot || '—' }}</td>
            <td>{{ entry.candidatesSnapshot || '—' }}</td>
            <td>{{ entry.moment || '—' }}</td>
          </tr>
          <tr v-if="!reviewHistory.length">
            <td colspan="7" class="empty-state">还没有复核记录</td>
          </tr>
        </tbody>
      </table>
      </div>
    </details>

    <h3 class="section-title">到访详情与补记</h3>
    <VisitDetailPanel :initial-visit-id="visitParam" />
    <p class="detail-link">
      <a href="/visit-detail">在独立页面打开到访详情</a>
    </p>

    <h3 class="section-title">到访补记查询</h3>
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>补记</th>
            <th>到访编号</th>
            <th>原观察编号</th>
            <th>复核编号</th>
            <th>记录人员</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="note in supplementNotes" :key="String(note.id)" :data-testid="`supplement-log-${note.id}`">
            <td>{{ note['补记说明'] }}</td>
            <td>{{ note['到访编号'] }}</td>
            <td data-testid="supplement-observation-no">{{ note['原观察编号'] }}</td>
            <td data-testid="supplement-review-no">{{ note['复核编号'] }}</td>
            <td>{{ note['记录人员'] }}</td>
          </tr>
          <tr v-if="!supplementNotes.length">
            <td colspan="5" class="empty-state">还没有从到访提交的补记</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import VisitDetailPanel from '@/components/VisitDetailPanel.vue'
import {
  importDeskContextObservations,
  importObservations,
  importSampleObservations,
  listReviewHistory,
  listReviewQueue,
  listSupplementNotes,
  submitReview as submitReviewAction,
  type QueueItem,
  type QueueSnapshot,
  type SubmitReviewResult,
} from '@/api/pending-review-service'
import type { EntryRow } from '@/data/types'

const route = useRoute()
const router = useRouter()

const queue = ref<QueueSnapshot>({ items: [], counts: { '待分配': 0, '配对失效': 0, '已完成': 0, '已关闭': 0 } })
const form = ref({ observationNo: '', reviewer: '', note: '' })
const submitting = ref(false)
const message = ref('')
const messageError = ref(false)
const lastResult = ref<SubmitReviewResult | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const reviewHistory = ref<ReturnType<typeof listReviewHistory>>([])
const supplementNotes = ref<EntryRow[]>([])

const visitParam = computed(() => {
  const query = route.query.visit
  return typeof query === 'string' ? query : ''
})

const statCards = computed(() => [
  { label: '待复核观察', value: queue.value.items.length },
  { label: '还等分配', value: queue.value.counts['待分配'] },
  { label: '曾有配对后失效', value: queue.value.counts['配对失效'] },
  { label: '已完成复核', value: queue.value.counts['已完成'] },
  { label: '到访补记', value: supplementNotes.value.length },
])

function stateClass(state: string): string {
  if (state === '已完成') return 'state-done'
  if (state === '配对失效') return 'state-stale'
  if (state === '已关闭') return 'state-closed'
  return 'state-waiting'
}

function setMessage(text: string, error = false) {
  message.value = text
  messageError.value = error
}

async function reload() {
  queue.value = listReviewQueue()
  reviewHistory.value = listReviewHistory()
  supplementNotes.value = listSupplementNotes()
}

async function importLocalContext() {
  const result = importDeskContextObservations()
  setMessage(result.message, !result.ok)
  await reload()
}

async function importSample() {
  const result = importSampleObservations()
  setMessage(result.message, !result.ok)
  await reload()
}

function pickFile() {
  fileInput.value?.click()
}

async function importFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const text = await file.text()
    const payload = JSON.parse(text)
    const result = importObservations(payload, `文件 ${file.name}`)
    setMessage(result.message, !result.ok)
  } catch (error) {
    setMessage(error instanceof Error ? `读取文件失败：${error.message}` : '读取文件失败', true)
  } finally {
    input.value = ''
    await reload()
  }
}

function fillObservation(item: QueueItem) {
  form.value.observationNo = item.observationNo
}

function clearForm() {
  form.value = { observationNo: '', reviewer: form.value.reviewer, note: '' }
}

async function submitReview() {
  submitting.value = true
  lastResult.value = null
  setMessage('')
  try {
    const result = submitReviewAction(form.value)
    lastResult.value = result
    setMessage(result.message, !result.ok)
    if (result.ok) {
      form.value = { observationNo: '', reviewer: form.value.reviewer, note: '' }
    }
  } finally {
    submitting.value = false
    await reload()
  }
}

async function submitFor(observationNo: string) {
  form.value.observationNo = observationNo
  await submitReview()
}

function openVisitDetail(visitId: string) {
  void router.replace({ query: { ...route.query, visit: visitId } })
}

onMounted(reload)
</script>

<style scoped>
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.notice { padding: 10px 12px; border-radius: 8px; background: #eef6ee; color: #1d5a3c; border: 1px solid #cfe4d3; }
.notice-error { background: #fdf1f0; color: #a22b28; border-color: #f2d3d1; }
.section-title { margin: 26px 0 10px; font-size: 19px; }
.filter-wide { flex: 1 1 240px; }
.detail-link { margin: 8px 0 0; font-size: 12px; }
.candidate-list { margin: 0; padding-left: 18px; }
.candidate-list li { margin: 2px 0; }
.region-tag { display: inline-block; margin-left: 6px; background: #e6ede7; color: #344e40; border-radius: 999px; padding: 0 8px; font-size: 11px; }
.pair-mark { margin-left: 6px; color: #1d5a3c; font-size: 11px; }
.suggest-mark { margin-left: 6px; background: #ab6e29; color: #fff; border-radius: 999px; padding: 0 8px; font-size: 11px; }
.stale-text { color: #a22b28; font-size: 12px; }
.state-badge { display: inline-block; border-radius: 999px; padding: 2px 10px; font-size: 12px; }
.state-waiting { background: #eef2f7; color: #334155; }
.state-done { background: #dcf1e4; color: #1d5a3c; }
.state-stale { background: #fbe4e2; color: #a22b28; }
.state-closed { background: #e5e7eb; color: #4b5563; }
.state-hint { display: block; margin-top: 4px; color: var(--muted); font-size: 11px; }
.history-block { margin-top: 22px; background: #fff; border: 1px solid var(--border); border-radius: 10px; padding: 12px; }
.history-block summary { cursor: pointer; font-weight: 600; margin-bottom: 10px; }
.history-block .table-scroll { border: 0; }
.visit-detail { background: #fff; border: 1px solid var(--border); border-radius: 10px; padding: 16px; }
.visit-detail h4 { margin: 0 0 12px; }
.visit-detail dl { display: grid; grid-template-columns: 110px 1fr; gap: 6px 12px; margin: 0 0 14px; }
.visit-detail dt { color: var(--muted); font-size: 12px; }
.visit-detail dd { margin: 0; font-size: 13px; }
.multiline { white-space: pre-wrap; }
.supplement-form { border-top: 1px solid var(--border); padding-top: 12px; }
.supplement-list h5 { margin: 12px 0 6px; }
.supplement-list li { margin: 4px 0; font-size: 13px; }
</style>
