import type { EntryRow } from '@/data/types'

// 本机观察：手机端离线记录、带到工作台的待复核笔记。
export const MODULE = 'observation'
export const ENTITY = '本机观察'
export const NAME = '本机观察'
export const OPERATION_TERM = '确认观察'
export const FIELDS = ["观察编号", "点位名称", "区域名称", "记录人", "观察时刻", "观察笔记", "经纬坐标", "设备编号", "现场说明", "来源", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["观察编号", "点位名称", "观察笔记"]
export const STATUS_ORDER = ["待复核", "已复核", "已关闭"]
export const ACTION_RULES: Record<string, string> = {
  "完成复核": "已复核",
  "关闭观察": "已关闭",
  "重新打开": "待复核",
}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
