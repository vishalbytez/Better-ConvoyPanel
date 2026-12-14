import http from '@/api/http'
import { ServerStateData, rawDataToServerStateData } from '@/api/server/getState'

export type AdminPowerAction =
    | 'start'
    | 'restart'
    | 'shutdown'
    | 'kill'
    | 'reset'

export type BulkServerAction =
    | 'start'
    | 'restart'
    | 'shutdown'
    | 'suspend'
    | 'unsuspend'

export interface ProvisionTemplate {
    uuid: string
    id: number
    name: string
    group_name: string
    vmid: number
}

export interface ProvisionCheckResponse {
    server_id: string
    vmid: number
    status: string | null
    proxmox_reachable: boolean
    config_exists: boolean
    message: string
    templates: ProvisionTemplate[]
    suggested_template_uuid: string | null
}

export const getAdminServerState = async (
    serverId: string
): Promise<ServerStateData> => {
    const {
        data: { data },
    } = await http.get(`/api/admin/servers/${serverId}/state`)
    return rawDataToServerStateData(data)
}

export const sendAdminServerPower = async (
    serverId: string,
    action: AdminPowerAction
): Promise<void> => {
    await http.post(`/api/admin/servers/${serverId}/power`, { action })
}

export const bulkServerAction = async (
    serverIds: string[],
    action: BulkServerAction
): Promise<{
    succeeded: string[]
    failed: { id: string; name: string; error: string }[]
}> => {
    const {
        data: { data },
    } = await http.post('/api/admin/servers/bulk', {
        server_ids: serverIds,
        action,
    })
    return data
}

export const getProvisionCheck = async (
    serverId: string
): Promise<ProvisionCheckResponse> => {
    const {
        data: { data },
    } = await http.get(`/api/admin/servers/${serverId}/provision-check`)
    return data
}

export const retryServerProvision = async (
    serverId: string,
    payload: {
        template_uuid: string
        account_password?: string
        start_on_completion: boolean
        regenerate_vmid: boolean
        mode: 'auto' | 'create' | 'rebuild' | 'sync'
    }
): Promise<{ id: string; vmid: number; status: string; mode: string }> => {
    const {
        data: { data },
    } = await http.post(`/api/admin/servers/${serverId}/retry-provision`, payload)
    return data
}
