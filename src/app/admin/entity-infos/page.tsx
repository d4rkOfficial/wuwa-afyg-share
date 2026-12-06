import { redirect } from 'next/navigation'

// 编辑页已迁到 /edit/entity-infos；旧地址保留为跳转，避免收藏 / 分享链接失效。
export default function LegacyAdminEntityInfosPage() {
    redirect('/edit/entity-infos')
}
