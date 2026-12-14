import http from '@/api/http'

export const impersonateUser = async (
    userId: number,
    redirect: string = '/'
): Promise<void> => {
    const {
        data: { data },
    } = await http.post(`/api/admin/users/${userId}/impersonate`, {
        redirect,
    })
    window.location.href = data.redirect || '/'
}

export const stopImpersonation = async (): Promise<void> => {
    const {
        data: { data },
    } = await http.post('/api/client/impersonate/stop')
    window.location.href = data.redirect || '/admin/users'
}
