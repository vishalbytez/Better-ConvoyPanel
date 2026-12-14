import { getBranding } from '@/util/branding'
import { useFlashKey } from '@/util/useFlash'
import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { FormProvider, useForm } from 'react-hook-form'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { z } from 'zod'

import { resetPassword } from '@/api/auth/password'

import Button from '@/components/elements/Button'
import TextInputForm from '@/components/elements/forms/TextInputForm'
import TextInput from '@/components/elements/inputs/TextInput'

import LoginFormContainer from '@/components/auth/LoginFormContainer'

const schema = z
    .object({
        password: z
            .string()
            .min(8, 'Must be at least 8 characters')
            .max(191)
            .regex(/[A-Z]/, 'Must contain an uppercase letter')
            .regex(/[0-9]/, 'Must contain a number'),
        passwordConfirmation: z.string(),
    })
    .refine(v => v.password === v.passwordConfirmation, {
        message: 'Passwords do not match',
        path: ['passwordConfirmation'],
    })

const ResetPasswordContainer = () => {
    const { token } = useParams<{ token: string }>()
    const [searchParams] = useSearchParams()
    const email = searchParams.get('email') ?? ''
    const { clearFlashes, clearAndAddHttpError } = useFlashKey('auth:sign_in')
    const [done, setDone] = useState(false)

    useEffect(() => {
        document.title = `Reset Password | ${getBranding().name}`
        clearFlashes()
    }, [])

    const methods = useForm({
        resolver: zodResolver(schema),
        mode: 'onTouched',
        defaultValues: { password: '', passwordConfirmation: '' },
    })

    const submit = async (data: z.infer<typeof schema>) => {
        clearFlashes()
        try {
            await resetPassword({ token: token ?? '', email, ...data })
            setDone(true)
        } catch (e) {
            clearAndAddHttpError(e as Error)
        }
    }

    if (!token || !email || done) {
        return (
            <LoginFormContainer
                title={getBranding().name}
                description={done ? 'Password updated' : 'Invalid reset link'}
            >
                <p className='text-sm text-foreground mt-1'>
                    {done
                        ? 'You can now sign in with your new password. Any other active sessions have been signed out.'
                        : 'This link is incomplete or has expired. Request a new one to continue.'}
                </p>
                <div className='flex justify-end mt-6'>
                    <Link to={done ? '/auth/login' : '/auth/password'}>
                        <Button as='span' variant='filled' color='accent'>
                            {done ? 'Sign in' : 'Request new link'}
                        </Button>
                    </Link>
                </div>
            </LoginFormContainer>
        )
    }

    return (
        <LoginFormContainer
            title={getBranding().name}
            description='Choose a new password'
            submitting={methods.formState.isSubmitting}
        >
            <FormProvider {...methods}>
                <form onSubmit={methods.handleSubmit(submit)}>
                    <TextInput
                        label='Email'
                        value={email}
                        readOnly
                        disabled
                        className='mt-1 block w-full'
                    />
                    <TextInputForm
                        name='password'
                        label='New password'
                        description='At least 8 characters, including an uppercase letter and a number.'
                        type='password'
                        autoComplete='new-password'
                        className='mt-3 block w-full'
                        autoFocus
                    />
                    <TextInputForm
                        name='passwordConfirmation'
                        label='Confirm new password'
                        type='password'
                        autoComplete='new-password'
                        className='mt-3 block w-full'
                    />
                    <div className='flex items-center justify-between mt-6'>
                        <Link
                            to='/auth/login'
                            className='text-sm text-accent-500 hover:text-foreground'
                        >
                            Back to sign in
                        </Link>
                        <Button type='submit' variant='filled' color='accent'>
                            Reset password
                        </Button>
                    </div>
                </form>
            </FormProvider>
        </LoginFormContainer>
    )
}

export default ResetPasswordContainer
