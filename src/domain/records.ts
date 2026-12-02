import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  { key: 'order', label: '登版顺序', type: 'number', min: 1, max: 100 },
  { key: 'widths', label: '字粒宽度（点，逗号分隔）', type: 'text' },
  { key: 'spaces', label: '必须留白处数', type: 'number', min: 0, max: 40 },
]

export const seedRecords: Item[] = [
  { id: 'J01', name: '木场下班戏', group: '节目卡题头', values: { order: 1, widths: '30,30,30,30,30', spaces: 2 }, note: '题头大号字，中央两处视觉留白。' },
  { id: 'J02', name: '周六 半城剧团', group: '团体与日期', values: { order: 2, widths: '24,24,22,22,22,22', spaces: 3 }, note: '日期字有两枚窄体替代。' },
  { id: 'J03', name: '第一折 市集', group: '节目顺序', values: { order: 3, widths: '24,25,24,24,24,24', spaces: 2 }, note: '折号后有独立空位。' },
  { id: 'J04', name: '第二折 雨棚', group: '节目顺序', values: { order: 4, widths: '24,24,24,25,24,24', spaces: 2 }, note: '保留题目两段空位。' },
  { id: 'J05', name: '第三折 散场', group: '节目顺序', values: { order: 5, widths: '25,24,24,24,24,24', spaces: 2 }, note: '某枚三字偏厚，按 25 点记录。' },
  { id: 'J06', name: '南岸夜排社', group: '角标与鸣谢', values: { order: 6, widths: '28,28,27,26,28', spaces: 2 }, note: '版底落款留两处空位。' },
]
