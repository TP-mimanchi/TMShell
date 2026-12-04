import statue1 from './assets/prompt-icons/statue-1.png'
import statue2 from './assets/prompt-icons/statue-2.png'
import statue3 from './assets/prompt-icons/statue-3.png'
import eye1 from './assets/prompt-icons/eye-1.png'
import eye2 from './assets/prompt-icons/eye-2.png'
import eye3 from './assets/prompt-icons/eye-3.png'
import mask1 from './assets/prompt-icons/mask-1.png'
import mask2 from './assets/prompt-icons/mask-2.png'
import mask3 from './assets/prompt-icons/mask-3.png'

export interface PromptIconItem {
  id: string
  name: string
  seriesId: 'statue' | 'eye' | 'mask'
  src: string
  wide?: boolean
  glow: string
}

export interface PromptIconSeries {
  id: 'statue' | 'eye' | 'mask'
  seriesValue: string
  name: string
  subtitle: string
  accent: string
  items: PromptIconItem[]
}

export const PROMPT_ICON_SERIES: PromptIconSeries[] = [
  {
    id: 'statue',
    seriesValue: 'series:statue',
    name: '紫色雕塑系列',
    subtitle: '赛博紫晶棋子雕塑 · 3 款',
    accent: '#D946EF',
    items: [
      {
        id: 'statue-1',
        name: '紫晶王冠',
        seriesId: 'statue',
        src: statue1,
        glow: 'rgba(217, 70, 239, 0.5)',
      },
      {
        id: 'statue-2',
        name: '紫晶骑士',
        seriesId: 'statue',
        src: statue2,
        glow: 'rgba(217, 70, 239, 0.5)',
      },
      {
        id: 'statue-3',
        name: '紫晶圣塔',
        seriesId: 'statue',
        src: statue3,
        glow: 'rgba(217, 70, 239, 0.5)',
      },
    ],
  },
  {
    id: 'eye',
    seriesValue: 'series:eye',
    name: '魔眼系列',
    subtitle: '暗黑凝视魔眼 · 3 款',
    accent: '#22C55E',
    items: [
      {
        id: 'eye-1',
        name: '幽绿魔眼',
        seriesId: 'eye',
        src: eye1,
        wide: true,
        glow: 'rgba(34, 197, 94, 0.55)',
      },
      {
        id: 'eye-2',
        name: '赤焰魔眼',
        seriesId: 'eye',
        src: eye2,
        wide: true,
        glow: 'rgba(249, 115, 22, 0.55)',
      },
      {
        id: 'eye-3',
        name: '幻紫漩涡',
        seriesId: 'eye',
        src: eye3,
        wide: true,
        glow: 'rgba(192, 132, 252, 0.55)',
      },
    ],
  },
  {
    id: 'mask',
    seriesValue: 'series:mask',
    name: '武士面具系列',
    subtitle: '霓虹赛博武士面具 · 3 款',
    accent: '#EC4899',
    items: [
      {
        id: 'mask-1',
        name: '霓虹忍面',
        seriesId: 'mask',
        src: mask1,
        glow: 'rgba(236, 72, 153, 0.5)',
      },
      {
        id: 'mask-2',
        name: '紫兜鬼面',
        seriesId: 'mask',
        src: mask2,
        glow: 'rgba(168, 85, 247, 0.5)',
      },
      {
        id: 'mask-3',
        name: '铁面游侠',
        seriesId: 'mask',
        src: mask3,
        glow: 'rgba(192, 132, 252, 0.45)',
      },
    ],
  },
]

const ITEM_MAP = new Map<string, PromptIconItem>()
const SERIES_MAP = new Map<string, PromptIconSeries>()

for (const series of PROMPT_ICON_SERIES) {
  SERIES_MAP.set(series.seriesValue, series)
  for (const item of series.items) {
    ITEM_MAP.set(item.id, item)
  }
}

export function resolvePromptIcon(
  promptIcon: string | undefined,
  promptIndex = 0,
): PromptIconItem | null {
  if (!promptIcon || promptIcon === 'default') return null

  const series = SERIES_MAP.get(promptIcon)
  if (series && series.items.length > 0) {
    const idx = Math.abs(promptIndex) % series.items.length
    return series.items[idx]
  }
  return ITEM_MAP.get(promptIcon) ?? null
}

export function getPromptIconLabel(promptIcon: string | undefined): string {
  if (!promptIcon || promptIcon === 'default') return '默认 ⌘ 符号'
  const series = SERIES_MAP.get(promptIcon)
  if (series) return `${series.name}（轮换）`
  const item = ITEM_MAP.get(promptIcon)
  if (item) return item.name
  return '默认 ⌘ 符号'
}
