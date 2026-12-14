import { getRecaptchaToken, preloadRecaptcha } from '@/util/recaptcha'
import { getBranding } from '@/util/branding'
import { useFlashKey } from '@/util/useFlash'
import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { FormProvider, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { z } from 'zod'

import login from '@/api/auth/login'

import Button from '@/components/elements/Button'
import TextInputForm from '@/components/elements/forms/TextInputForm'

import LoginFormContainer from '@/components/auth/LoginFormContainer'


const LoginContainer = () => {
    const { t: tAuth } = useTranslation('auth')
    const { t: tStrings } = useTranslation('strings')
    const { clearFlashes, clearAndAddHttpError } = useFlashKey('auth:sign_in')
    const location = useLocation()

    useEffect(() => {
        document.title = `Login | ${getBranding().name}`
        preloadRecaptcha()
    }, [])

    const schema = z.object({
        email: z.string().email().nonempty(),
        password: z.string().nonempty(),
    })

    const methods = useForm({
        resolver: zodResolver(schema),
        mode: 'onTouched',
        defaultValues: {
            email: '',
            password: '',
        },
    })

    const submit = async (data: z.infer<typeof schema>) => {
        clearFlashes()

        try {
            const recaptcha = await getRecaptchaToken()
            await login({ ...data, recaptcha })

            window.location = location.state?.from.pathname || '/'
        } catch (e) {
            console.error(e)

            clearAndAddHttpError(e as Error)
        }
    }

    return (
        <LoginFormContainer
            title={getBranding().name}
            description={tAuth('sign_in_description')}
            submitting={methods.formState.isSubmitting}
        >
            <FormProvider {...methods}>
                <form onSubmit={methods.handleSubmit(submit)}>
                    <TextInputForm
                        name={'email'}
                        label={tStrings('email')}
                        autoComplete={'email'}
                        className='mt-1 block w-full'
                        autoFocus
                    />
                    <TextInputForm
                        name={'password'}
                        label={tStrings('password')}
                        autoComplete={'password'}
                        type='password'
                        className='mt-1 block w-full'
                    />
                    <div className='flex items-center justify-between mt-6'>
                        <Link
                            to='/auth/password'
                            className='text-sm text-accent-500 hover:text-foreground'
                        >
                            Forgot password?
                        </Link>
                        <Button type='submit' variant='filled' color='accent'>
                            {tAuth('sign_in')}
                        </Button>
                    </div>
                </form>
            </FormProvider>
        </LoginFormContainer>
    )
}

export default LoginContainer