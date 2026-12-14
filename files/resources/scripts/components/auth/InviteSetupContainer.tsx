import { getBranding } from '@/util/branding'
import { useFlashKey } from '@/util/useFlash'
import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { FormProvider, useForm } from 'react-hook-form'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { z } from 'zod'

import { InviteInfo, acceptInvite, getInvite } from '@/api/auth/invite'
import { httpErrorToHuman } from '@/api/http'

import Button from '@/components/elements/Button'
import Spinner from '@/components/elements/Spinner'
import TextInputForm from '@/components/elements/forms/TextInputForm'
import TextInput from '@/components/elements/inputs/TextInput'

import LoginFormContainer from '@/components/auth/LoginFormContainer'

const schema = z
    .object({
        name: z.string().trim().min(2, 'Enter your name').max(60),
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

const InviteSetupContainer = () => {
    const { token } = useParams<{ token: string }>()
    const [searchParams] = useSearchParams()
    const email = searchParams.get('email') ?? ''
    const { clearFlashes, clearAndAddHttpError } = useFlashKey('auth:sign_in')
    const [invite, setInvite] = useState<InviteInfo | null>(null)
    const [error, setError] = useState<string | null>(null)

    const methods = useForm({
        resolver: zodResolver(schema),
        mode: 'onTouched',
        defaultValues: { name: '', password: '', passwordConfirmation: '' },
    })

    useEffect(() => {
        document.title = `Set up your account | ${getBranding().name}`
        clearFlashes()
        if (!token || !email) {
            setError('This invitation link is incomplete.')
            return
        }
        getInvite(token, email)
            .then(info => {
                setInvite(info)
                methods.reset({ name: info.name ?? '', password: '', passwordConfirmation: '' })
            })
            .catch(e => setError(httpErrorToHuman(e)))
    }, [token, email])

    const submit = async (data: z.infer<typeof schema>) => {
        clearFlashes()
        try {
            const redirect = await acceptInvite(token ?? '', { email, ...data })
            // Full reload so the app picks up the new session.
            window.location.href = redirect || '/'
        } catch (e) {
            clearAndAddHttpError(e as Error)
        }
    }

    if (error) {
        return (
            <LoginFormContainer title={getBranding().name} description='Invitation not valid'>
                <p className='text-sm text-foreground mt-1'>{error}</p>
                <div className='flex justify-end mt-6'>
                    <Link to='/auth/login'>
                        <Button as='span' variant='filled' color='accent'>
                            Go to sign in
                        </Button>
                    </Link>
                </div>
            </LoginFormContainer>
        )
    }

    if (!invite) {
        return (
            <LoginFormContainer title={getBranding().name} description='Checking your invitation…'>
                <div className='py-6'>
                    <Spinner />
                </div>
            </LoginFormContainer>
        )
    }

    return (
        <LoginFormContainer
            title={getBranding().name}
            description='Set up your account'
            submitting={methods.formState.isSubmitting}
        >
            <p className='text-sm text-accent-500 mt-1'>
                <span className='text-foreground font-medium'>{invite.invited_by ?? 'A server owner'}</span>{' '}
                invited you
                {invite.server ? (
                    <>
                        {' '}
                        to manage <span className='text-foreground font-medium'>{invite.server}</span>
                    </>
                ) : null}
                . Choose a password to finish setting up your account.
            </p>
            <FormProvider {...methods}>
                <form onSubmit={methods.handleSubmit(submit)}>
                    <TextInput label='Email' value={invite.email} readOnly disabled className='mt-4 block w-full' />
                    <TextInputForm
                        name='name'
                        label='Your name'
                        autoComplete='name'
                        className='mt-3 block w-full'
                        autoFocus
                    />
                    <TextInputForm
                        name='password'
                        label='Password'
                        description='At least 8 characters, including an uppercase letter and a number.'
                        type='password'
                        autoComplete='new-password'
                        className='mt-3 block w-full'
                    />
                    <TextInputForm
                        name='passwordConfirmation'
                        label='Confirm password'
                        type='password'
                        autoComplete='new-password'
                        className='mt-3 block w-full'
                    />
                    <div className='flex items-center justify-between mt-6'>
                        <span className='text-xs text-accent-500'>
                            Link expires{' '}
                            {new Date(invite.expires_at).toLocaleString(undefined, {
                                day: '2-digit',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                            })}
                        </span>
                        <Button type='submit' variant='filled' color='accent'>
                            Create account
                        </Button>
                    </div>
                </form>
            </FormProvider>
        </LoginFormContainer>
    )
}

export default InviteSetupContainer
