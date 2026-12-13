import { Image, ImageOff } from 'lucide-react'
import { useBackgroundToggle } from './background-toggle'

/** 页首的背景图开关；当前主题没有背景图时不渲染。外观由各主题传入的按钮类名决定 */
export function BackgroundToggle({ className, size = 18 }: { className?: string; size?: number }) {
  const { available, hidden, toggle } = useBackgroundToggle()
  if (!available) return null
  const label = hidden ? '显示背景图' : '关闭背景图'
  return (
    <button type="button" className={className} aria-label={label} title={label} aria-pressed={!hidden} onClick={toggle}>
      {hidden ? <ImageOff size={size} /> : <Image size={size} />}
    </button>
  )
}
