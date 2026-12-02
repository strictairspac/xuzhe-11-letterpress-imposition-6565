import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  { key: 'plate', label: '版号', type: 'text' },
  { key: 'line', label: '版框净宽', type: 'number', unit: '点', min: 10, max: 600 },
  { key: 'gap', label: '每处最小留白', type: 'number', unit: '点', min: 0, max: 30 },
  { key: 'small', label: '3 点空铅盘', type: 'number', unit: '片', min: 0, max: 100 },
  { key: 'medium', label: '5 点空铅盘', type: 'number', unit: '片', min: 0, max: 100 },
  { key: 'large', label: '8 点空铅盘', type: 'number', unit: '片', min: 0, max: 100 },
]

export const scenarios: Scenario[] = [
  { name: '节目卡首印', description: '按排台常备的空铅盘记录试排。', values: { plate: '节目卡·168', line: 168, gap: 2, small: 14, medium: 14, large: 14 } },
  { name: '午班空铅盘', description: '部分空铅尚在上版任务，核对当前盘余量。', values: { plate: '节目卡·168', line: 168, gap: 2, small: 2, medium: 2, large: 2 } },
  { name: '窄版试车', description: '把同一行文字移到横向较窄的版框。', values: { plate: '窄版·150', line: 150, gap: 3, small: 14, medium: 14, large: 14 } },
]
