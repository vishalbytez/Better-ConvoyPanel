import http from '@/api/http'

export interface PermissionGroup {
    label: string
    description: string
    permissions: Record<string, string>
}

export interface Subuser {
    id: number
    user: { name: string | null; email: string }
    permissions: string[]
    status: 'accepted' | 'pending' | 'not_accepted'
    invite_expires_at: string | null
    created_at: string | null
}

export interface SubuserList {
    data: Subuser[]
    meta: { groups: Record<string, PermissionGroup>; max: number }
}

export const getSubusers = async (uuid: string): Promise<SubuserList> =>
    (await http.get(`/api/client/servers/${uuid}/users`)).data

export const createSubuser = async (uuid: string, email: string, permissions: string[]) =>
    (await http.post(`/api/client/servers/${uuid}/users`, { email, permissions })).data.data as Subuser

export const updateSubuser = async (uuid: string, id: number, permissions: string[]) =>
    (await http.put(`/api/client/servers/${uuid}/users/${id}`, { permissions })).data.data as Subuser

export const resendInvite = async (uuid: string, id: number) =>
    (await http.post(`/api/client/servers/${uuid}/users/${id}/resend`)).data.data as Subuser

export const deleteSubuser = (uuid: string, id: number) =>
    http.delete(`/api/client/servers/${uuid}/users/${id}`)
