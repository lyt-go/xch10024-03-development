import type { EntryRow } from '@/data/types'

/**
 * 待复核观察与到访的配对规则。
 *
 * 只按「区域 + 点位名称」和「观察时刻附近的到访时刻」配对：
 * - 南坡即使有同名点位、同一观察员，区域不同也不能进入候选；
 * - 已撤回或还是草稿的到访不能作为可用候选；
 * - 同一观察只允许一笔生效复核。
 */
export const CANDIDATE_WINDOW_MINUTES = 10
export const OBSERVATION_KEY = 'observation'
export const REVIEW_KEY = 'review'
export const VISIT_KEY = 'visit'
export const REVIEW_NUMBER_FIELD = '复核编号'
export const OBSERVATION_NUMBER_FIELD = '观察编号'
export const OBSERVATION_REF_FIELD = '记录编号'
export const PAIRED_VISIT_FIELD = '配对到访编号'

export type QueueState = '待分配' | '已完成' | '配对失效' | '已关闭'

export type Candidate = {
  visit: EntryRow
  id: number
  time: string
  observer: string
  status: string
  diffMinutes: number
  paired: boolean
}

type ParsedMoment = { minuteOfDay: number; timestamp: number | null }

function normalize(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, '')
}

export function deriveRegion(value: unknown): string {
  const text = String(value ?? '')
  const match = text.match(/(北坡|南坡|东坡|西坡|中坡)/)
  return match ? match[1] : ''
}

export function observationRegion(row: EntryRow): string {
  return normalize(row['区域名称']) || deriveRegion(row['点位名称'])
}

export function visitRegion(row: EntryRow): string {
  return normalize(row['区域名称']) || deriveRegion(row['点位名称'])
}

export function parseMoment(value: unknown): ParsedMoment | null {
  const text = String(value ?? '').trim()
  if (!text) return null
  const timeMatch = text.match(/(\d{1,2}):(\d{2})/)
  if (!timeMatch) return null
  const minuteOfDay = Number(timeMatch[1]) * 60 + Number(timeMatch[2])
  const dateMatch = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (!dateMatch) {
    return { minuteOfDay, timestamp: null }
  }
  const timestamp = Date.UTC(
    Number(dateMatch[1]),
    Number(dateMatch[2]) - 1,
    Number(dateMatch[3]),
    Number(timeMatch[1]),
    Number(timeMatch[2]),
  )
  return { minuteOfDay, timestamp }
}

export function minutesApart(left: unknown, right: unknown): number | null {
  const a = parseMoment(left)
  const b = parseMoment(right)
  if (!a || !b) return null
  if (a.timestamp !== null && b.timestamp !== null) {
    return Math.abs(a.timestamp - b.timestamp) / 60000
  }
  return Math.abs(a.minuteOfDay - b.minuteOfDay)
}

export function samePoint(observation: EntryRow, visit: EntryRow): boolean {
  if (normalize(observation['点位名称']) !== normalize(visit['点位名称'])) {
    return false
  }
  const left = observationRegion(observation)
  const right = visitRegion(visit)
  // 两边都有区域时必须一致；历史到访没有区域时退化成只按点位名称匹配。
  if (left && right && left !== right) {
    return false
  }
  return true
}

export function isVisitUsable(visit: EntryRow): boolean {
  return visit.status !== '草稿' && visit.status !== '已撤回' && visit.status !== '已关闭'
}

export function visitCandidates(observation: EntryRow, visits: EntryRow[]): EntryRow[] {
  return visits.filter((visit) => {
    if (!isVisitUsable(visit)) return false
    if (!samePoint(observation, visit)) return false
    const diff = minutesApart(observation['观察时刻'], visit['到访时刻'])
    return diff !== null && diff <= CANDIDATE_WINDOW_MINUTES
  })
}

export function candidateList(
  observation: EntryRow,
  visits: EntryRow[],
  pairedVisitId?: string | number,
): Candidate[] {
  const paired = String(pairedVisitId ?? '')
  return visitCandidates(observation, visits)
    .map((visit) => ({
      visit,
      id: Number(visit.id),
      time: String(visit['到访时刻'] ?? ''),
      observer: String(visit['观察人员'] ?? ''),
      status: String(visit.status ?? ''),
      diffMinutes: minutesApart(observation['观察时刻'], visit['到访时刻']) ?? Number.MAX_SAFE_INTEGER,
      paired: paired !== '' && String(visit.id) === paired,
    }))
    .sort((a, b) => {
      if (a.diffMinutes !== b.diffMinutes) return a.diffMinutes - b.diffMinutes
      const aMoment = parseMoment(a.time)
      const bMoment = parseMoment(b.time)
      const aMinute = aMoment?.timestamp ?? aMoment?.minuteOfDay ?? 0
      const bMinute = bMoment?.timestamp ?? bMoment?.minuteOfDay ?? 0
      if (aMinute !== bMinute) return aMinute - bMinute
      return a.id - b.id
    })
}

/**
 * 在工作台可用的候选里挑一笔：优先时刻最近；同样近时取较早的到访。
 * 08:55 的观察会先配到 08:50；08:50 被撤回后，会改配到 09:00。
 */
export function selectCandidate(candidates: Candidate[]): Candidate | null {
  return candidates[0] ?? null
}

export function reviewNumber(review: EntryRow): string {
  return String(review[REVIEW_NUMBER_FIELD] || review['登记编号'] || '')
}

export function reviewObservationNo(review: EntryRow): string {
  return String(review[OBSERVATION_REF_FIELD] ?? '').trim()
}

export function isEffectiveReview(review: EntryRow): boolean {
  return review.status === '已确认'
}

export function reviewsForObservation(
  observationNo: string,
  reviews: EntryRow[],
): EntryRow[] {
  return reviews
    .filter((review) => reviewObservationNo(review) === String(observationNo))
    .sort((a, b) => Number(b.id) - Number(a.id))
}

export function activeReviewFor(
  observationNo: string,
  reviews: EntryRow[],
): EntryRow | null {
  return (
    reviewsForObservation(observationNo, reviews).find((review) => isEffectiveReview(review)) ?? null
  )
}

export function pairedVisitFor(
  review: EntryRow | null,
  visits: EntryRow[],
): EntryRow | null {
  if (!review) return null
  const pairedId = String(review[PAIRED_VISIT_FIELD] ?? '')
  if (!pairedId) return null
  const visit = visits.find((row) => String(row.id) === pairedId)
  if (!visit || !isVisitUsable(visit)) return null
  return visit
}

export function queueStateFor(
  observation: EntryRow,
  reviews: EntryRow[],
  visits: EntryRow[],
): QueueState {
  if (String(observation.status) === '已关闭') return '已关闭'
  const observationNo = String(observation[OBSERVATION_NUMBER_FIELD] ?? '').trim()
  const active = activeReviewFor(observationNo, reviews)
  if (!active) return '待分配'
  return pairedVisitFor(active, visits) ? '已完成' : '配对失效'
}

export function candidateSnapshot(candidates: Candidate[]): string {
  if (!candidates.length) return ''
  return candidates
    .map(
      (candidate) =>
        `到访#${candidate.id} ${candidate.time} ${candidate.observer}（${candidate.status}）`,
    )
    .join('；')
}

export function candidateLabel(visit: EntryRow): string {
  return `到访#${visit.id} ${String(visit['到访时刻'] ?? '')} ${String(
    visit['观察人员'] ?? '',
  )}（${String(visit.status ?? '')}）`
}
