// 上游图鉴富文本渲染：只接受 <color>、<size>、<highlight>、<te> 等安全标签，
// 其余文本全部转义；numbers 开启时把正文中的数字着色。
import { cn } from '@/design'
import { colorizeNumbers, richTextToHtml } from '@/lib/utils/rich-text'

export default function RichText({
    text,
    numbers = false,
    className
}: {
    text: string | null | undefined
    numbers?: boolean
    className?: string
}) {
    const html = numbers ? colorizeNumbers(richTextToHtml(text ?? '')) : richTextToHtml(text ?? '')
    return <div className={cn('wk-rich', className)} dangerouslySetInnerHTML={{ __html: html }} />
}
