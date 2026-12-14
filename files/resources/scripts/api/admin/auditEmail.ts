import http from '@/api/http'

export interface PageMeta {
    current_page: number
    last_page: number
    per_page: number
    total: number
}

export interface AuditLogItem {
    id: number
    user_id: number | null
    actor_type: 'admin' | 'user' | 'api' | 'system'
    actor_name: string | null
    actor_email: string | null
    action: string
    description: string
    method: string | null
    path: string | null
    subject_type: string | null
    subject_label: string | null
    status_code: number | null
    ip: string | null
    user_agent: string | null
    properties: Record<string, any> | null
    created_at: string
}

export interface AuditAdmin {
    id: number
    name: string | null
    email: string | null
    total: number
}

export const getAuditLogs = async (params: {
    page: number
    search?: string
    user_id?: string | null
    actor_type?: string | null
    result?: string | null
}) => {
    const { data } = await http.get('/api/admin/audit-logs', {
        params: {
            page: params.page,
            per_page: 25,
            search: params.search || undefined,
            user_id: params.user_id || undefined,
            actor_type: params.actor_type || undefined,
            result: params.result || undefined,
        },
    })
    return data as { data: AuditLogItem[]; admins: AuditAdmin[]; meta: PageMeta }
}

export interface EmailLogItem {
    id: number
    user_id: number | null
    to_email: string
    to_name: string | null
    template_key: string
    template_name: string
    subject: string
    status: 'queued' | 'sent' | 'failed'
    error: string | null
    attempts: number
    sent_at: string | null
    created_at: string
}

export const getEmailLogs = async (params: {
    page: number
    search?: string
    status?: string | null
    template?: string | null
}) => {
    const { data } = await http.get('/api/admin/email-logs', {
        params: {
            page: params.page,
            per_page: 25,
            search: params.search || undefined,
            status: params.status || undefined,
            template: params.template || undefined,
        },
    })
    return data as {
        data: EmailLogItem[]
        summary: { sent: number; queued: number; failed: number }
        templates: { key: string; name: string }[]
        meta: PageMeta
    }
}

export const getEmailLog = async (id: number) => {
    const { data } = await http.get(`/api/admin/email-logs/${id}`)
    return data.data as {
        id: number
        subject: string
        to_email: string
        status: string
        error: string | null
        html: string
    }
}

export interface TemplateSummary {
    key: string
    name: string
    description: string
    subject: string
    enabled: boolean
    customized: boolean
    sent_count: number
}

export interface TemplateDetail {
    key: string
    name: string
    description: string
    subject: string
    body: string
    enabled: boolean
    customized: boolean
    default_subject: string
    default_body: string
    variables: { name: string; label: string }[]
}

export const getTemplates = async () => {
    const { data } = await http.get('/api/admin/notification-templates')
    return data.data as TemplateSummary[]
}

export const getTemplate = async (key: string) => {
    const { data } = await http.get(`/api/admin/notification-templates/${key}`)
    return data.data as TemplateDetail
}

export const updateTemplate = async (
    key: string,
    values: { subject: string; body: string; enabled: boolean }
) => {
    const { data } = await http.put(`/api/admin/notification-templates/${key}`, values)
    return data.data as TemplateDetail
}

export const resetTemplate = async (key: string) => {
    const { data } = await http.post(`/api/admin/notification-templates/${key}/reset`)
    return data.data as TemplateDetail
}

export const previewTemplate = async (
    key: string,
    values: { subject: string; body: string }
) => {
    const { data } = await http.post(`/api/admin/notification-templates/${key}/preview`, values)
    return data.data as { subject: string; html: string }
}

export const testTemplate = async (
    key: string,
    values: { to: string; subject: string; body: string }
) => {
    const { data } = await http.post(`/api/admin/notification-templates/${key}/test`, values)
    return data.data as { sent: boolean; to: string }
}
