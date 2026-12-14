import http from '@/api/http'

export interface FailedJobItem {
    id: number
    uuid: string
    queue: string
    connection: string
    display_name: string
    short_name: string
    error_summary: string
    exception: string
    payload: Record<string, any>
    failed_at: string
}

export interface HorizonJobItem {
    id: string
    name: string
    short_name: string
    status: string
    queue: string
    created_at: string | null
    completed_at: string | null
    failed_at: string | null
    exception: string | null
}

export interface ServerTaskItem {
    id: string
    uuid: string
    internal_id: number
    name: string
    hostname: string
    vmid: number
    status: string
    updated_at: string | null
    user: { id: number; name: string; email: string } | null
    node: { id: number; name: string } | null
}

export interface TasksResponse {
    summary: {
        failed_total: number
        horizon_active: boolean
        horizon_pending: number
        horizon_failed: number
        horizon_recent: number
        server_tasks: number
    }
    failed_jobs: {
        items: FailedJobItem[]
        pagination: {
            total: number
            per_page: number
            current_page: number
            total_pages: number
        }
    }
    horizon_jobs: HorizonJobItem[]
    server_tasks: ServerTaskItem[]
}

export const getTasks = async (params?: {
    page?: number
    perPage?: number
    search?: string
}): Promise<TasksResponse> => {
    const {
        data: { data },
    } = await http.get('/api/admin/tasks', {
        params: {
            page: params?.page ?? 1,
            per_page: params?.perPage ?? 20,
            search: params?.search ?? '',
        },
    })
    return data
}

export const retryFailedJob = async (uuid: string): Promise<void> => {
    await http.post(`/api/admin/tasks/failed/${uuid}/retry`)
}

export const retryLatestFailedJobs = async (limit = 25): Promise<number> => {
    const {
        data: { data },
    } = await http.post('/api/admin/tasks/failed/retry-latest', { limit })
    return data.count
}

export const forgetFailedJob = async (uuid: string): Promise<void> => {
    await http.delete(`/api/admin/tasks/failed/${uuid}`)
}

export const flushFailedJobs = async (): Promise<void> => {
    await http.delete('/api/admin/tasks/failed')
}

export const clearServerStatus = async (serverId: string): Promise<void> => {
    await http.post(`/api/admin/tasks/servers/${serverId}/clear-status`)
}
