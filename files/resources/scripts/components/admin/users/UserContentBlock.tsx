import useNotify from '@/util/useNotify'
import { EyeIcon } from '@heroicons/react/24/outline'
import { useState } from 'react'

import { impersonateUser } from '@/api/admin/users/impersonateUser'
import useUserSWR from '@/api/admin/users/useUserSWR'

import Button from '@/components/elements/Button'
import Card from '@/components/elements/Card'
import PageContentBlock, {
    PageContentBlockProps,
} from '@/components/elements/PageContentBlock'

interface Props extends PageContentBlockProps {
    title: string
}

const UserContentBlock: React.FC<Props> = ({ title, children, ...props }) => {
    const { data: user } = useUserSWR()
    const [loading, setLoading] = useState(false)
    const notify = useNotify()

    const handleImpersonate = async () => {
        setLoading(true)
        try {
            await impersonateUser(user.id)
        } catch {
            setLoading(false)
            notify({
                message: 'Failed to impersonate user.',
                color: 'red',
            })
        }
    }

    return (
        <PageContentBlock title={`${title} | ${user.name}`} {...props}>
            <Card className='mb-6 !p-4 flex flex-wrap items-center justify-between gap-3'>
                <div>
                    <p className='font-semibold text-foreground'>{user.name}</p>
                    <p className='text-xs text-accent-500'>{user.email}</p>
                </div>
                <Button
                    size='sm'
                    variant='filled'
                    loading={loading}
                    onClick={handleImpersonate}
                >
                    <span className='inline-flex items-center gap-1.5'>
                        <EyeIcon className='w-3.5 h-3.5' />
                        <span>View as User</span>
                    </span>
                </Button>
            </Card>
            {children}
        </PageContentBlock>
    )
}

export default UserContentBlock
