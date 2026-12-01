// 手机入口（public/desk）保存观察时，会把同一份记录镜像到 localStorage，
// 同一浏览器打开工作台时可以直接「带入本机观察」。跨设备则通过导出的 JSON 文件带入。
export const DESK_OBSERVATION_KEY = 'field-notebook-desk:observations'

export type DeskObservation = {
  id?: string
  observationNo?: string
  site?: string
  note?: string
  recorder?: string
  created?: string
  point?: { lat: number; lon: number; accuracy: number } | null
  [field: string]: unknown
}

export function readDeskContext(): unknown[] {
  if (typeof window === 'undefined' || !window.localStorage) return []
  const raw = window.localStorage.getItem(DESK_OBSERVATION_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * 没有手机上下文时的一小组示例笔记，导入后可立刻在待复核视图里练习配对。
 */
export function sampleDeskObservations(): DeskObservation[] {
  return [
    {
      id: 'local-demo-1',
      observationNo: 'OBS-LOCAL-1',
      site: '北坡观测点',
      note: '坡面脚印被风吹淡，只在灌丛背风处还留有清晰轮廓。',
      recorder: '林岚',
      created: '2026-12-01T08:54:00+08:00',
      point: { lat: 31.20483, lon: 119.41801, accuracy: 5 },
    },
    {
      id: 'local-demo-2',
      observationNo: 'OBS-LOCAL-2',
      site: '北坡观测点',
      note: '换班时补拍的坡面全景，雪线比早上低了一截。',
      recorder: '陈棠',
      created: '2026-12-01T09:04:00+08:00',
      point: { lat: 31.2047, lon: 119.41814, accuracy: 7 },
    },
  ]
}
