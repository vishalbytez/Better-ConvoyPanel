import http from '@/api/http'

export interface ActivityEntry {
    id: number
    created_at: string
    description: string
    action: string
    role: 'owner' | 'subuser' | 'staff' | 'system' | 'user'
    actor: string
    actor_email: string | null
    ip: string | null
    failed: boolean
}

export interface ActivityPage {
    data: ActivityEntry[]
    meta: { total: number; current_page: number; last_page: number }
}

export const getServerActivity = async (uuid: string, page: number, search: string): Promise<ActivityPage> =>
    (await http.get(`/api/client/servers/${uuid}/activity`, { params: { page, search: search || undefined } })).data
