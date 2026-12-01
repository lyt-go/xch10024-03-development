import { listRows, refreshStore, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import type { Candidate, QueueState } from '@/domain/pending-review'
import {
  candidateLabel,
  candidateList,
  candidateSnapshot,
  isEffectiveReview,
  observationRegion,
  parseMoment,
  pairedVisitFor,
  selectCandidate,
} from '@/domain/pending-review'
import { readDeskContext, sampleDeskObservations } from '@/data/desk-sample'

const OBSERVATION_KEY = 'observation'
const REVIEW_KEY = 'review'
const VISIT_KEY = 'visit'
const NOTE_KEY = 'note'

export const REVIEW_STATUS_EFFECTIVE = '已确认'
export const REVIEW_STATUS_INVALID = '配对失效'
export const REVIEW_STATUS_WITHDRAWN = '已撤回'
export const REVIEW_PAIRING_ACTIVE = '生效'

const DEFAULT_REVIEWER = '值班复核员'
const DEFAULT_REVIEW_NOTE = '按配对到访完成复核'
const DEFAULT_SUPPLEMENT_AUTHOR = '值班员'

function nowStamp(): string {
  return new Date().toISOString()
}

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function nextId(rows: EntryRow[]): number {
  return Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
}

function reviewNumberFor(id: number | string): string {
  return `REV-${String(id).padStart(4, '0')}`
}

function observationKey(row: EntryRow): string {
  return text(row['观察编号']) || text(row['登记编号'])
}

function reviewObservationKey(row: EntryRow): string {
  return text(row['记录编号'])
}

function reviewIsActive(review: EntryRow): boolean {
  return review.status === REVIEW_STATUS_EFFECTIVE && isEffectiveReview(review)
}

function reviewForObservation(
  observationNo: string,
  reviews: EntryRow[],
): EntryRow[] {
  return reviews
    .filter((review) => reviewObservationKey(review) === observationNo)
    .sort((a, b) => Number(b.id) - Number(a.id))
}

function latestReviewFor(
  observationNo: string,
  reviews: EntryRow[],
): EntryRow | null {
  return reviewForObservation(observationNo, reviews)[0] ?? null
}

function activeReviewFor(
  observationNo: string,
  reviews: EntryRow[],
  visits: EntryRow[],
): EntryRow | null {
  return (
    reviewForObservation(observationNo, reviews).find(
      (review) => reviewIsActive(review) && pairedVisitFor(review, visits),
    ) ?? null
  )
}

function findObservation(observationNo: string, rows: EntryRow[]): EntryRow | null {
  const key = text(observationNo)
  return (
    rows.find((row) => observationKey(row) === key) ??
    rows.find((row) => text(row['登记编号']) === key) ??
    null
  )
}

/**
 * 处理另一窗口撤回造成的失效配对：
 * - 生效复核的配对到访已撤回/已删除 → 这条复核标为「配对失效」，仍保留配对与候选快照；
 * - 观察重新回到「待复核」，可随时再提交，工作台会用仍有效的到访重新配对。
 * 只改必要字段，重复调用不会产生新的变更。
 */
function reconcilePairings(): void {
  refreshStore()
  const reviews = listRows(REVIEW_KEY)
  const visits = listRows(VISIT_KEY)
  let reviewsChanged = false
  let observationsChanged = false

  const nextReviews = reviews.map((review) => {
    if (!reviewIsActive(review)) return review
    if (!text(review['配对到访编号'])) return review
    if (pairedVisitFor(review, visits)) return review
    reviewsChanged = true
    return {
      ...review,
      status: REVIEW_STATUS_INVALID,
      pending: false,
      abnormal: true,
      '配对状态': REVIEW_STATUS_INVALID,
      '失效原因': `原配对到访#${text(review['配对到访编号'])} 已被撤回或失效`,
    }
  })
  if (reviewsChanged) {
    saveRows(REVIEW_KEY, nextReviews)
  }

  const observations = listRows(OBSERVATION_KEY)
  const activeSource = reviewsChanged ? nextReviews : reviews
  const nextObservations = observations.map((observation) => {
    if (String(observation.status) === '已关闭') return observation
    const number = observationKey(observation)
    const latest = latestReviewFor(number, activeSource)
    const shouldBeReviewed =
      latest !== null &&
      latest.status === REVIEW_STATUS_EFFECTIVE &&
      pairedVisitFor(latest, visits) !== null
    const current = String(observation.status)
    if (shouldBeReviewed && current !== '已复核') {
      observationsChanged = true
      return { ...observation, status: '已复核', pending: false, abnormal: false }
    }
    if (!shouldBeReviewed && current === '已复核') {
      observationsChanged = true
      return { ...observation, status: '待复核', pending: true, abnormal: false }
    }
    return observation
  })
  if (observationsChanged) {
    saveRows(OBSERVATION_KEY, nextObservations)
  }
}

export type QueueStateLabel = QueueState

export type ReviewHistoryEntry = {
  review: EntryRow
  reviewNo: string
  status: string
  pairedVisitId: string
  pairedSnapshot: string
  candidatesSnapshot: string
  moment: string
}

export type QueueItem = {
  observation: EntryRow
  observationNo: string
  pointName: string
  regionName: string
  observedAt: string
  state: QueueStateLabel
  stateLabel: string
  latestReview: EntryRow | null
  activeReview: EntryRow | null
  reviewNo: string
  pairedVisit: EntryRow | null
  pairedSnapshot: string
  candidates: Candidate[]
  suggested: Candidate | null
  history: ReviewHistoryEntry[]
  supplementCount: number
}

function historyOf(review: EntryRow): ReviewHistoryEntry {
  return {
    review,
    reviewNo: text(review['复核编号']) || text(review['登记编号']),
    status: String(review.status),
    pairedVisitId: text(review['配对到访编号']),
    pairedSnapshot: text(review['配对到访快照']),
    candidatesSnapshot: text(review['候选快照']),
    moment: text(review['复核时刻']),
  }
}

function describeState(
  latest: EntryRow | null,
  visits: EntryRow[],
): QueueStateLabel {
  if (!latest) return '待分配'
  if (latest.status === REVIEW_STATUS_EFFECTIVE) {
    return pairedVisitFor(latest, visits) ? '已完成' : '配对失效'
  }
  if (latest.status === REVIEW_STATUS_INVALID) return '配对失效'
  return '待分配'
}

function buildQueueItem(
  observation: EntryRow,
  reviews: EntryRow[],
  visits: EntryRow[],
  notes: EntryRow[],
): QueueItem {
  const observationNo = observationKey(observation)
  const latestReview = latestReviewFor(observationNo, reviews)
  const activeReview = activeReviewFor(observationNo, reviews, visits)
  // 生效复核优先；否则保留最近一笔旧复核，让「配对失效」的行仍能看到原配对与复核编号。
  const effective = activeReview ?? latestReview
  const pairedVisit = activeReview ? pairedVisitFor(activeReview, visits) : null
  const candidates = candidateList(observation, visits, pairedVisit ? pairedVisit.id : undefined)
  const state = describeState(latestReview, visits)
  return {
    observation,
    observationNo,
    pointName: text(observation['点位名称']),
    regionName: observationRegion(observation) || text(observation['区域名称']),
    observedAt: text(observation['观察时刻']),
    state,
    stateLabel: state,
    latestReview,
    activeReview,
    reviewNo: effective ? text(effective['复核编号']) : '',
    pairedVisit,
    pairedSnapshot: effective ? text(effective['配对到访快照']) : '',
    candidates,
    suggested: selectCandidate(candidates),
    history: reviewForObservation(observationNo, reviews).map(historyOf),
    supplementCount: notes.filter((note) => text(note['原观察编号']) === observationNo).length,
  }
}

export type QueueSnapshot = {
  items: QueueItem[]
  counts: { '待分配': number; '配对失效': number; '已完成': number; '已关闭': number }
}

export function listReviewQueue(): QueueSnapshot {
  reconcilePairings()
  const observations = listRows(OBSERVATION_KEY)
  const reviews = listRows(REVIEW_KEY)
  const visits = listRows(VISIT_KEY)
  const notes = listRows(NOTE_KEY)
  const items = observations
    .filter((observation) => String(observation.status) !== '已关闭')
    .map((observation) => buildQueueItem(observation, reviews, visits, notes))
    .sort((a, b) => {
      const left = parseMoment(a.observedAt)
      const right = parseMoment(b.observedAt)
      return (
        (right?.timestamp ?? right?.minuteOfDay ?? 0) -
        (left?.timestamp ?? left?.minuteOfDay ?? 0)
      )
    })
  const counts = { '待分配': 0, '配对失效': 0, '已完成': 0, '已关闭': 0 }
  for (const item of items) {
    counts[item.state] += 1
  }
  return { items, counts }
}

export function getQueueItem(observationNo: string): QueueItem | null {
  reconcilePairings()
  const observation = findObservation(observationNo, listRows(OBSERVATION_KEY))
  if (!observation) return null
  return buildQueueItem(
    observation,
    listRows(REVIEW_KEY),
    listRows(VISIT_KEY),
    listRows(NOTE_KEY),
  )
}

export type HistoryRow = QueueItem['history'][number] & {
  observationNo: string
  pointName: string
  observedAt: string
}

/** 复核来源：队列里的观察、已关闭观察、被撤回的旧复核都能查到当时的配对与候选快照。 */
export function listReviewHistory(): HistoryRow[] {
  reconcilePairings()
  const observations = listRows(OBSERVATION_KEY)
  const reviews = listRows(REVIEW_KEY)
  const visits = listRows(VISIT_KEY)
  const rows: HistoryRow[] = []
  for (const review of reviews) {
    const observationNo = reviewObservationKey(review)
    if (!observationNo) continue
    const observation = findObservation(observationNo, observations)
    rows.push({
      ...historyOf(review),
      observationNo,
      pointName: observation ? text(observation['点位名称']) : '',
      observedAt: observation ? text(observation['观察时刻']) : '',
    })
  }
  if (observations.length) {
    const covered = new Set(rows.map((row) => row.observationNo))
    const empty = observations.filter((observation) => !covered.has(observationKey(observation)))
    if (empty.length) {
      const queue = empty.map((observation) =>
        buildQueueItem(observation, reviews, visits, listRows(NOTE_KEY)),
      )
      for (const item of queue) {
        if (!item.history.length) continue
        for (const entry of item.history) {
          rows.push({
            ...entry,
            observationNo: item.observationNo,
            pointName: item.pointName,
            observedAt: item.observedAt,
          })
        }
      }
    }
  }
  return rows.sort((a, b) => Number(b.review.id) - Number(a.review.id))
}

export function listSupplementNotes(): EntryRow[] {
  refreshStore()
  return listRows(NOTE_KEY)
    .filter((note) => text(note['原观察编号']) !== '')
    .sort((a, b) => Number(b.id) - Number(a.id))
}

export function refreshCandidates(observationNo: string): Candidate[] {
  reconcilePairings()
  const observation = findObservation(observationNo, listRows(OBSERVATION_KEY))
  if (!observation) return []
  return candidateList(observation, listRows(VISIT_KEY))
}

export type SubmitReviewResult = {
  ok: boolean
  message: string
  reviewNo?: string
  observationNo?: string
  pairedVisitId?: string
  pairedSnapshot?: string
  candidates?: Candidate[]
}

/**
 * 复核员只提交原观察编号：
 * 工作台按点位（区域必须一致）与观察时刻附近（±10 分钟）从仍有效的到访里自动配对，
 * 不用先点选某一笔到访。同一观察只允许一笔生效复核；原配对被撤回后，
 * 这条观察可以重新提交并改配到仍有效的到访。
 */
export function submitReview(values: {
  observationNo: string
  reviewer?: string
  note?: string
}): SubmitReviewResult {
  reconcilePairings()
  const observationNo = text(values.observationNo)
  if (!observationNo) {
    return { ok: false, message: '请提交原观察编号' }
  }
  const observations = listRows(OBSERVATION_KEY)
  const observation = findObservation(observationNo, observations)
  if (!observation) {
    return { ok: false, message: `没有找到观察编号为 ${observationNo} 的本机观察` }
  }
  if (String(observation.status) === '已关闭') {
    return { ok: false, message: '这条观察已关闭，不能提交复核' }
  }
  const reviews = listRows(REVIEW_KEY)
  const visits = listRows(VISIT_KEY)
  const active = activeReviewFor(observationKey(observation), reviews, visits)
  if (active) {
    return {
      ok: false,
      message: `同一观察只能完成一笔生效复核，当前生效复核编号 ${text(active['复核编号'])}`,
    }
  }
  const candidates = candidateList(observation, visits)
  const chosen = selectCandidate(candidates)
  if (!chosen) {
    return {
      ok: false,
      message: `观察编号 ${observationNo} 附近没有可用到访：需同点位且时刻相差不超过 10 分钟，已撤回的到访不参与配对`,
    }
  }

  const reviewer = text(values.reviewer) || DEFAULT_REVIEWER
  const revisionNote = text(values.note) || DEFAULT_REVIEW_NOTE
  const reviewId = nextId(reviews)
  const reviewNo = reviewNumberFor(reviewId)

  // 仍生效但配对失效的旧复核转成「配对失效」留档；生效且可配对的已在上面拒绝重复提交。
  const nextReviews = reviews.map((review) => {
    if (!reviewIsActive(review)) return review
    if (reviewObservationKey(review) !== observationKey(observation)) return review
    return {
      ...review,
      status: REVIEW_STATUS_INVALID,
      pending: false,
      abnormal: true,
      '配对状态': REVIEW_STATUS_INVALID,
      '失效原因': `原配对到访#${text(review['配对到访编号'])} 已被撤回或失效`,
    }
  })
  const review: EntryRow = {
    id: reviewId,
    status: REVIEW_STATUS_EFFECTIVE,
    pending: false,
    abnormal: false,
    '记录编号': observationKey(observation),
    '复核人员': reviewer,
    '修订说明': revisionNote,
    '复核编号': reviewNo,
    '配对到访编号': String(chosen.id),
    '配对到访快照': candidateLabel(chosen.visit),
    '候选快照': candidateSnapshot(candidates),
    '配对状态': REVIEW_PAIRING_ACTIVE,
    '复核时刻': nowStamp(),
    '登记编号': reviewNo,
    '负责人': reviewer,
    '生效版本': 'V1',
    '附注': stateHintFor(observation, chosen),
  }
  nextReviews.push(review)
  saveRows(REVIEW_KEY, nextReviews)

  const nextObservations = observations.map((row) =>
    observationKey(row) === observationKey(observation)
      ? { ...row, status: '已复核', pending: false, abnormal: false }
      : row,
  )
  saveRows(OBSERVATION_KEY, nextObservations)

  return {
    ok: true,
    message: `观察 ${observationNo} 已完成复核，复核编号 ${reviewNo}，配对 ${candidateLabel(
      chosen.visit,
    )}`,
    reviewNo,
    observationNo: observationKey(observation),
    pairedVisitId: String(chosen.id),
    pairedSnapshot: candidateLabel(chosen.visit),
    candidates,
  }
}

function stateHintFor(observation: EntryRow, candidate: Candidate): string {
  const region = observationRegion(observation)
  return `按${region ? region + '·' : ''}${text(observation['点位名称'])}与观察时刻 ${text(
    observation['观察时刻'],
  )} 自动配对，时刻差 ${Math.round(candidate.diffMinutes)} 分钟`
}

export type VisitDetail = {
  visit: EntryRow
  pairedReview: EntryRow | null
  observation: EntryRow | null
  observationNo: string
  reviewNo: string
  canSupplement: boolean
  supplements: EntryRow[]
}

export function getVisitDetail(visitId: number | string): VisitDetail | null {
  reconcilePairings()
  const visits = listRows(VISIT_KEY)
  const visit = visits.find((row) => String(row.id) === String(visitId))
  if (!visit) return null
  const reviews = listRows(REVIEW_KEY)
  const observations = listRows(OBSERVATION_KEY)
  const notes = listRows(NOTE_KEY)
  const pairedReview =
    [...reviews]
      .sort((a, b) => Number(b.id) - Number(a.id))
      .find(
        (review) =>
          text(review['配对到访编号']) === String(visit.id) &&
          reviewIsActive(review) &&
          pairedVisitFor(review, visits),
      ) ?? null
  const observationNo = pairedReview ? reviewObservationKey(pairedReview) : ''
  const observation = observationNo
    ? findObservation(observationNo, observations)
    : null
  const supplements = observationNo
    ? notes.filter(
        (note) =>
          text(note['原观察编号']) === observationNo &&
          text(note['到访编号']) === String(visit.id),
      )
    : []
  return {
    visit,
    pairedReview,
    observation,
    observationNo,
    reviewNo: pairedReview ? text(pairedReview['复核编号']) : '',
    canSupplement: pairedReview !== null && observation !== null,
    supplements,
  }
}

export type SupplementResult = {
  ok: boolean
  message: string
  observationNo?: string
  reviewNo?: string
}

/**
 * 从实际配对的到访提交补记。另一笔到访（即使是同一观察的候选）没有生效配对，
 * 提交会被拒绝；补记会写回原观察，并在随手笔记里留下原观察编号与复核编号。
 */
export function submitSupplement(values: {
  visitId: string | number
  text: string
  author?: string
}): SupplementResult {
  reconcilePairings()
  const body = text(values.text)
  if (!body) {
    return { ok: false, message: '请填写补记说明' }
  }
  const detail = getVisitDetail(values.visitId)
  if (!detail) {
    return { ok: false, message: `没有找到编号为 ${values.visitId} 的到访` }
  }
  if (!detail.pairedReview || !detail.observation) {
    return {
      ok: false,
      message: `到访#${detail.visit.id} 不是任何生效复核的配对到访，不能提交这条观察的补记`,
    }
  }
  const observationNo = detail.observationNo
  const reviewNo = detail.reviewNo
  const author = text(values.author) || DEFAULT_SUPPLEMENT_AUTHOR
  const notes = listRows(NOTE_KEY)
  const noteId = nextId(notes)
  const note: EntryRow = {
    id: noteId,
    status: '已确认',
    pending: false,
    abnormal: false,
    '记录编号': observationNo,
    '原观察编号': observationNo,
    '复核编号': reviewNo,
    '到访编号': String(detail.visit.id),
    '补记说明': body,
    '记录人员': author,
    '登记编号': `NOTE-${String(noteId).padStart(4, '0')}`,
    '负责人': author,
    '生效版本': 'V1',
    '附注': `从到访#${detail.visit.id} ${text(detail.visit['到访时刻'])} 提交`,
  }
  notes.push(note)
  saveRows(NOTE_KEY, notes)

  const observations = listRows(OBSERVATION_KEY)
  const nextObservations = observations.map((row) => {
    if (observationKey(row) !== observationNo) return row
    const line = `[补记 ${author} ${text(detail.visit['到访时刻'])}] ${body}`
    const existing = text(row['现场说明'])
    return { ...row, '现场说明': existing ? `${existing}\n${line}` : line }
  })
  saveRows(OBSERVATION_KEY, nextObservations)

  const updated = listRows(REVIEW_KEY).map((row) =>
    text(row['复核编号']) === reviewNo
      ? {
          ...row,
          '修订说明': `${text(row['修订说明'])}；补记：${body}`,
        }
      : row,
  )
  saveRows(REVIEW_KEY, updated)

  return {
    ok: true,
    message: `补记已登记：原观察 ${observationNo}，复核编号 ${reviewNo}，到访#${detail.visit.id}`,
    observationNo,
    reviewNo,
  }
}

export type ImportObservationResult = {
  ok: boolean
  message: string
  imported: number
  skipped: number
}

function formatPoint(point: unknown): string {
  if (!point || typeof point !== 'object') return ''
  const record = point as Record<string, unknown>
  const lat = Number(record.lat)
  const lon = Number(record.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return ''
  const accuracy = Number(record.accuracy)
  const suffix = Number.isFinite(accuracy) ? `（±${Math.round(accuracy)} 米）` : ''
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}${suffix}`
}

function formatMoment(value: unknown): string {
  if (value === undefined || value === null || value === '') return ''
  const parsed = new Date(String(value))
  if (Number.isNaN(parsed.getTime())) return String(value)
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(
    parsed.getHours(),
  )}:${pad(parsed.getMinutes())}`
}

function readableObservationNo(record: Record<string, unknown>): string {
  const explicit = text(record['观察编号']) || text(record.observationNo)
  if (explicit) return explicit
  const created = text(record.created)
  const parsed = created ? new Date(created) : null
  if (parsed && !Number.isNaN(parsed.getTime())) {
    const pad = (part: number) => String(part).padStart(2, '0')
    const stamp = `${pad(parsed.getMonth() + 1)}${pad(parsed.getDate())}-${pad(parsed.getHours())}${pad(
      parsed.getMinutes(),
    )}`
    // 同一笔本机记录无论导入几次都会得到同一编号；用来源 id/内容生成短后缀。
    const fingerprint = `${text(record.id)}|${text(record.site)}|${text(record.note)}`
    let hash = 0
    for (let i = 0; i < fingerprint.length; i += 1) {
      hash = (hash * 31 + fingerprint.charCodeAt(i)) % 65536
    }
    return `OBS-${stamp}-${hash.toString(16).toUpperCase().padStart(4, '0')}`
  }
  return ''
}

function stableObservationNo(record: Record<string, unknown>, index: number): string {
  const readable = readableObservationNo(record)
  if (readable) return readable
  const sourceId = text(record.id) || text(record['来源编号'])
  if (sourceId) {
    return `OBS-${sourceId.replace(/[^0-9a-zA-Z]/g, '').slice(0, 8).toUpperCase()}`
  }
  const fingerprint = `${text(record.site)}|${text(record.created)}|${text(record.note)}`
  let hash = 0
  for (let i = 0; i < fingerprint.length; i += 1) {
    hash = (hash * 31 + fingerprint.charCodeAt(i)) % 999983
  }
  return `OBS-LOCAL${String(hash).padStart(6, '0')}${index}`
}

function mapDeskRecord(
  raw: unknown,
  index: number,
  source: string,
): Record<string, string> | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const pointName = text(record['点位名称']) || text(record.site) || text(record['记录地点'])
  const note =
    text(record['观察笔记']) || text(record.note) || text(record['观察主题'])
  if (!pointName || !note) return null
  const observationNo = stableObservationNo(record, index)
  const region =
    text(record['区域名称']) ||
    (String(pointName).match(/(北坡|南坡|东坡|西坡|中坡)/)?.[1] ?? '')
  const recorder =
    text(record['记录人']) || text(record.recordedBy) || text(record.recorder) || text(record.observer)
  const moment =
    text(record['观察时刻']) ||
    formatMoment(record.observedAt ?? record.created ?? record['记录时刻'])
  const coordinates =
    formatPoint(record.point) ||
    text(record['经纬坐标']) ||
    text(record.coordinates)
  const device =
    text(record['设备编号']) || text(record.device)
  return {
    '观察编号': observationNo,
    '点位名称': pointName,
    '区域名称': region,
    '记录人': recorder,
    '观察时刻': moment,
    '观察笔记': note,
    '经纬坐标': coordinates,
    '设备编号': device,
    '现场说明': text(record['现场说明']),
    '来源': text(record['来源']) || source,
    '登记编号': observationNo,
    '负责人': recorder,
    '生效版本': '',
    '附注': text(record['附注']),
  }
}

/**
 * 把手机本机保存的观察笔记带入工作台。
 * 同一观察编号只导入一次；已导入观察的复核进度不会被覆盖。
 */
export function importObservations(
  payload: unknown,
  source = '手机本机',
): ImportObservationResult {
  refreshStore()
  const records = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' &&
        Array.isArray((payload as Record<string, unknown>).observations)
      ? ((payload as Record<string, unknown>).observations as unknown[])
      : []
  if (!records.length) {
    return { ok: false, message: '没有读到本机观察记录', imported: 0, skipped: 0 }
  }
  const observations = listRows(OBSERVATION_KEY)
  const existingKeys = new Set(
    observations.map((row) => observationKey(row)).filter(Boolean),
  )
  const incoming: EntryRow[] = []
  let skipped = 0
  let id = nextId(observations)
  records.forEach((raw, index) => {
    const mapped = mapDeskRecord(raw, index, source)
    if (!mapped) {
      skipped += 1
      return
    }
    if (existingKeys.has(mapped['观察编号'])) {
      skipped += 1
      return
    }
    existingKeys.add(mapped['观察编号'])
    incoming.push({
      id,
      status: '待复核',
      pending: true,
      abnormal: false,
      ...mapped,
    })
    id += 1
  })
  if (!incoming.length) {
    return {
      ok: false,
      message: `本机观察都已导入过（跳过 ${skipped} 条）`,
      imported: 0,
      skipped,
    }
  }
  saveRows(OBSERVATION_KEY, [...observations, ...incoming])
  return {
    ok: true,
    message: `已导入 ${incoming.length} 条本机观察${skipped ? `，跳过 ${skipped} 条` : ''}`,
    imported: incoming.length,
    skipped,
  }
}

export function importDeskContextObservations(): ImportObservationResult {
  const context = readDeskContext()
  if (!context.length) {
    return {
      ok: false,
      message: '本机上下文里还没有观察记录，请在手机端先保存观察',
      imported: 0,
      skipped: 0,
    }
  }
  return importObservations(context, '手机本机')
}

export function importSampleObservations(): ImportObservationResult {
  return importObservations(sampleDeskObservations(), '手机本机（示例）')
}
