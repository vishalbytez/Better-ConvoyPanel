import http from '@/api/http'

export const requestPasswordReset = async (
    email: string,
    recaptcha?: string | null
): Promise<string> => {
    const { data } = await http.post('/forgot-password', {
        email,
        ...(recaptcha ? { 'g-recaptcha-response': recaptcha } : {}),
    })
    return data.message as string
}

export const resetPassword = async (values: {
    token: string
    email: string
    password: string
    passwordConfirmation: string
}): Promise<string> => {
    const { data } = await http.post('/reset-password', {
        token: values.token,
        email: values.email,
        password: values.password,
        password_confirmation: values.passwordConfirmation,
    })
    return data.message as string
}
