import http from '@/api/http'

export interface InviteInfo {
    email: string
    name: string | null
    invited_by: string | null
    server: string | null
    expires_at: string
}

export const getInvite = async (token: string, email: string): Promise<InviteInfo> =>
    (await http.get(`/api/auth/invite/${token}`, { params: { email } })).data.data

export const acceptInvite = async (
    token: string,
    values: { email: string; name: string; password: string; passwordConfirmation: string }
): Promise<string> => {
    const { data } = await http.post(`/api/auth/invite/${token}`, {
        email: values.email,
        name: values.name,
        password: values.password,
        password_confirmation: values.passwordConfirmation,
    })
    return data.data.redirect as string
}
