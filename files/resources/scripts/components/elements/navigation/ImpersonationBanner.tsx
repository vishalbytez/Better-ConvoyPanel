import { useStoreState } from '@/state'
import useNotify from '@/util/useNotify'
import { ArrowUturnLeftIcon, EyeIcon } from '@heroicons/react/24/outline'
import { useState } from 'react'

import { stopImpersonation } from '@/api/admin/users/impersonateUser'

interface ExtendedWindow extends Window {
    ConvoyImpersonator?: {
        id: number
        name: string
    } | null
}

const ImpersonationBanner = () => {
    const impersonator = (window as ExtendedWindow).ConvoyImpersonator
    const user = useStoreState(state => state.user.data)
    const [loading, setLoading] = useState(false)
    const notify = useNotify()

    if (!impersonator) {
        return null
    }

    const handleExit = () => {
        setLoading(true)
        stopImpersonation().catch(() => {
            setLoading(false)
            notify({
                message: 'Failed to return to admin session.',
                color: 'red',
            })
        })
    }

    return (
        <div className='bg-amber-500 text-black px-4 py-2 text-xs font-medium flex flex-wrap items-center justify-between gap-2 z-[2500]'>
            <div className='flex items-center gap-2'>
                <EyeIcon className='w-4 h-4 shrink-0' />
                <span>
                    Viewing as <strong>{user?.name}</strong> ({user?.email}) ·
                    Impersonated by <strong>{impersonator.name}</strong>
                </span>
            </div>
            <button
                type='button'
                disabled={loading}
                onClick={handleExit}
                className='inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-black text-white hover:bg-black/80 transition-colors cursor-pointer disabled:opacity-60'
            >
                <ArrowUturnLeftIcon className='w-3.5 h-3.5' />
                <span>{loading ? 'Returning...' : 'Return to Admin'}</span>
            </button>
        </div>
    )
}

export default ImpersonationBanner
