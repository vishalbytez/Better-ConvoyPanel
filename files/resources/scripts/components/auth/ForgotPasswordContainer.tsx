import { getRecaptchaToken, preloadRecaptcha } from '@/util/recaptcha'
import { getBranding } from '@/util/branding'
import { useFlashKey } from '@/util/useFlash'
import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { FormProvider, useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'

import { requestPasswordReset } from '@/api/auth/password'

import Button from '@/components/elements/Button'
import TextInputForm from '@/components/elements/forms/TextInputForm'

import LoginFormContainer from '@/components/auth/LoginFormContainer'

const schema = z.object({
    email: z.string().email('Enter a valid email address'),
})

const ForgotPasswordContainer = () => {
    const { clearFlashes, clearAndAddHttpError } = useFlashKey('auth:sign_in')
    const [sentTo, setSentTo] = useState<string | null>(null)

    useEffect(() => {
        document.title = `Reset Password | ${getBranding().name}`
        preloadRecaptcha()
        clearFlashes()
    }, [])

    const methods = useForm({
        resolver: zodResolver(schema),
        mode: 'onTouched',
        defaultValues: { email: '' },
    })

    const submit = async (data: z.infer<typeof schema>) => {
        clearFlashes()
        try {
            const recaptcha = await getRecaptchaToken()
            await requestPasswordReset(data.email.trim(), recaptcha)
            setSentTo(data.email.trim())
        } catch (e) {
            clearAndAddHttpError(e as Error)
        }
    }

    return (
        <LoginFormContainer
            title={getBranding().name}
            description={sentTo ? 'Check your email' : 'Reset your password'}
            submitting={methods.formState.isSubmitting}
        >
            {sentTo ? (
                <>
                    <p className='text-sm text-foreground mt-1'>
                        If an account exists for <span className='font-medium'>{sentTo}</span>,
                        you will receive a link to reset your password. The link expires in 60
                        minutes.
                    </p>
                    <div className='flex items-center justify-between mt-6'>
                        <button
                            type='button'
                            onClick={() => setSentTo(null)}
                            className='text-sm text-accent-500 hover:text-foreground bg-transparent border-0 p-0 cursor-pointer'
                        >
                            Use a different email
                        </button>
                        <Link to='/auth/login'>
                            <Button as='span' variant='filled' color='accent'>
                                Back to sign in
                            </Button>
                        </Link>
                    </div>
                </>
            ) : (
                <FormProvider {...methods}>
                    <form onSubmit={methods.handleSubmit(submit)}>
                        <TextInputForm
                            name='email'
                            label='Email'
                            autoComplete='email'
                            className='mt-1 block w-full'
                            autoFocus
                        />
                        <div className='flex items-center justify-between mt-6'>
                            <Link
                                to='/auth/login'
                                className='text-sm text-accent-500 hover:text-foreground'
                            >
                                Back to sign in
                            </Link>
                            <Button type='submit' variant='filled' color='accent'>
                                Send reset link
                            </Button>
                        </div>
                    </form>
                </FormProvider>
            )}
        </LoginFormContainer>
    )
}

export default ForgotPasswordContainer
