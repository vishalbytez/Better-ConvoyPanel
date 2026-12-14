import { useStoreState } from '@/state'
import { ServerContext } from '@/state/server'
import { MagnifyingGlassIcon } from '@heroicons/react/20/solid'
import { ArrowPathIcon, ClipboardDocumentListIcon } from '@heroicons/react/24/outline'
import { Badge, Pagination } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useEffect, useState } from 'react'
import useSWR from 'swr'

import { ActivityEntry, getServerActivity } from '@/api/server/activity'

import Button from '@/components/elements/Button'
import Card from '@/components/elements/Card'
import Spinner from '@/components/elements/Spinner'
import TextInput from '@/components/elements/inputs/TextInput'
import ServerContentBlock from '@/components/servers/ServerContentBlock'

const formatDateTime = (iso: string) =>
    new Date(iso).toLocaleString(undefined, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    })

const roleBadge: Record<ActivityEntry['role'], { label: string; color: string }> = {
    owner: { label: 'Owner', color: 'blue' },
    subuser: { label: 'Team', color: 'violet' },
    staff: { label: 'Support', color: 'orange' },
    system: { label: 'Automatic', color: 'gray' },
    user: { label: 'User', color: 'gray' },
}

const ActivityContainer = () => {
    const uuid = ServerContext.useStoreState(state => state.server.data!.uuid)
    const myEmail = useStoreState(state => state.user.data?.email)
    const [page, setPage] = useState(1)
    const [search, setSearch] = useState('')
    const [debounced] = useDebouncedValue(search, 300)

    useEffect(() => setPage(1), [debounced])

    const { data, isValidating, mutate } = useSWR(
        ['server:activity', uuid, page, debounced],
        () => getServerActivity(uuid, page, debounced),
        { refreshInterval: 30000, keepPreviousData: true }
    )

    return (
        <ServerContentBlock title='Activity'>
            <div className='mb-6 flex flex-wrap items-start justify-between gap-4'>
                <div>
                    <h1 className='text-2xl font-semibold text-foreground'>Activity</h1>
                    <p className='description-small mt-1'>
                        Everything done on this server by you, your team and automatic schedules.
                    </p>
                </div>
                <div className='flex items-center gap-2'>
                    <TextInput
                        icon={<MagnifyingGlassIcon className='w-4 h-4' />}
                        placeholder='Search actions, users, IPs…'
                        value={search}
                        onChange={e => setSearch(e.currentTarget.value)}
                    />
                    <Button size='sm' loading={isValidating} onClick={() => mutate()} title='Refresh'>
                        <ArrowPathIcon className='w-4 h-4' />
                    </Button>
                </div>
            </div>

            {!data ? (
                <Spinner />
            ) : data.data.length === 0 ? (
                <Card className='!p-8 text-center'>
                    <ClipboardDocumentListIcon className='w-8 h-8 text-accent-400 mx-auto' />
                    <p className='text-sm font-medium text-foreground mt-3'>
                        {debounced ? 'No matching activity' : 'No activity yet'}
                    </p>
                    <p className='text-xs text-accent-500 mt-1'>Actions on this server will appear here.</p>
                </Card>
            ) : (
                <Card className='!p-0 overflow-hidden'>
                    <div className='overflow-x-auto'>
                        <table className='w-full text-sm'>
                            <thead>
                                <tr className='border-b border-accent-200 text-left text-xs text-accent-500'>
                                    <th className='px-4 py-3 font-medium'>Time</th>
                                    <th className='px-4 py-3 font-medium'>By</th>
                                    <th className='px-4 py-3 font-medium'>Action</th>
                                    <th className='px-4 py-3 font-medium'>IP</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.data.map(e => {
                                    const badge = roleBadge[e.role] ?? roleBadge.user
                                    const isMe = e.actor_email && e.actor_email === myEmail
                                    return (
                                        <tr key={e.id} className='border-b border-accent-200 last:border-0'>
                                            <td className='px-4 py-3 whitespace-nowrap text-xs text-accent-500'>
                                                {formatDateTime(e.created_at)}
                                            </td>
                                            <td className='px-4 py-3'>
                                                <div className='flex items-center gap-1.5'>
                                                    <span className='text-foreground font-medium'>
                                                        {isMe ? 'You' : e.actor}
                                                    </span>
                                                    <Badge size='xs' variant='light' color={badge.color}>
                                                        {badge.label}
                                                    </Badge>
                                                </div>
                                                {e.actor_email && !isMe && (
                                                    <p className='text-xs text-accent-500'>{e.actor_email}</p>
                                                )}
                                            </td>
                                            <td className='px-4 py-3'>
                                                <div className='flex items-center gap-2'>
                                                    <span className='text-foreground'>{e.description}</span>
                                                    {e.failed && (
                                                        <Badge size='xs' color='red' variant='light'>
                                                            Failed
                                                        </Badge>
                                                    )}
                                                </div>
                                            </td>
                                            <td className='px-4 py-3 font-mono text-xs text-accent-500 whitespace-nowrap'>
                                                {e.ip || '—'}
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}

            {data && data.meta.last_page > 1 && (
                <div className='flex items-center justify-between mt-4'>
                    <p className='text-xs text-accent-500'>{data.meta.total} entries</p>
                    <Pagination page={page} onChange={setPage} total={data.meta.last_page} size='sm' />
                </div>
            )}
        </ServerContentBlock>
    )
}

export default ActivityContainer
