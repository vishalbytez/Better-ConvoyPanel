import http from '@/api/http'

export interface LoginData {
    email: string
    password: string
    recaptcha?: string | null
}

export default ({ email, password, recaptcha }: LoginData): Promise<any> => {
    return http.post('/login', {
        email,
        password,
        ...(recaptcha ? { 'g-recaptcha-response': recaptcha } : {}),
    })
}