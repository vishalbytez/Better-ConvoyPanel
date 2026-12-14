import BrandFooter from '@/components/elements/BrandFooter'
import { LoadingOverlay } from '@mantine/core'
import { ReactNode } from 'react'

import FlashMessageRender from '@/components/elements/FlashMessageRenderer'
import Logo from '@/components/elements/Logo'
import ThemeSwitcher from '@/components/elements/ThemeSwitcher'

interface Props {
    title: string
    description: string
    children?: ReactNode
    submitting?: boolean
}

const LoginFormContainer = ({
    title,
    description,
    children,
    submitting,
}: Props) => {
    return (
        <div className='min-h-screen flex flex-col bg-accent-100'>
            <div className='flex-1 flex flex-col sm:justify-center items-center pt-6 sm:pt-0'>
                <div className='w-full sm:max-w-md'>
                    <FlashMessageRender
                        key={'auth:sign_in'}
                        className='px-6 sm:px-0 mb-3'
                    />
                    <div className='p-6 sm:bg-background sm:shadow-md overflow-hidden sm:rounded-md relative border border-accent-200'>
                        <LoadingOverlay visible={submitting || false} />
                        <div className='flex items-center gap-3 mb-1'>
                            <Logo className='w-9 h-9 rounded-lg' />
                            <h1 className='text-3xl font-bold text-foreground'>
                                {title}
                            </h1>
                        </div>
                        <p className='description'>{description}</p>
                        <div className='mt-3'>{children}</div>
                    </div>
                    <div className='flex justify-end px-6 sm:px-0 py-3 w-full'>
                        <div className='w-52'>
                            <ThemeSwitcher />
                        </div>
                    </div>
                </div>
            </div>
            <BrandFooter />
        </div>
    )
}

export default LoginFormContainer
