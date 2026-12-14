import { ServerContext } from '@/state/server'
import { usePermission } from '@/util/permissions'
import { CalendarDaysIcon } from '@heroicons/react/24/outline'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useSWR from 'swr'

import { getSchedules } from '@/api/server/schedules'

import Button from '@/components/elements/Button'
import Card from '@/components/elements/Card'
import Spinner from '@/components/elements/Spinner'
import ServerContentBlock from '@/components/servers/ServerContentBlock'
import {
    CronRow,
    ScheduleFormModal,
    StatusPill,
    formatDate,
} from '@/components/servers/schedules/ScheduleParts'

const SchedulesContainer = () => {
    const server = ServerContext.useStoreState(state => state.server.data!)
    const canManage = usePermission('schedules.manage')
    const navigate = useNavigate()
    const [creating, setCreating] = useState(false)

    const { data, mutate } = useSWR(['server:schedules', server.uuid], () => getSchedules(server.uuid), {
        refreshInterval: 15000,
    })

    return (
        <ServerContentBlock title='Schedules'>
            <div className='mb-6'>
                <h1 className='text-2xl font-semibold text-foreground'>Schedules</h1>
                <p className='description-small mt-1'>
                    Run tasks automatically: backups with automatic deletion of old ones, restarts and other power
                    actions.
                </p>
            </div>

            {!data ? (
                <Spinner />
            ) : (
                <>
                    {data.data.length === 0 ? (
                        <p className='text-sm text-center text-accent-500 py-6'>
                            There are no schedules configured for this server.
                        </p>
                    ) : (
                        <div className='space-y-2'>
                            {data.data.map(s => (
                                <Card
                                    key={s.id}
                                    className='!p-4 cursor-pointer hover:border-foreground/40 transition-colors'
                                    onClick={() => navigate(`/servers/${server.id}/schedules/${s.id}`)}
                                >
                                    <div className='flex flex-col md:flex-row md:items-center gap-4'>
                                        <div className='flex items-center gap-3 flex-1 min-w-0'>
                                            <CalendarDaysIcon className='w-5 h-5 text-accent-500 shrink-0' />
                                            <div className='min-w-0'>
                                                <p className='text-sm font-semibold text-foreground truncate'>{s.name}</p>
                                                <p className='text-xs text-accent-500'>
                                                    Last run at: {formatDate(s.last_run_at)}
                                                </p>
                                            </div>
                                        </div>
                                        <CronRow cron={s.cron} className='md:w-[26rem] shrink-0' />
                                        <div className='md:w-24 flex md:justify-end shrink-0'>
                                            <StatusPill s={s} />
                                        </div>
                                    </div>
                                </Card>
                            ))}
                        </div>
                    )}

                    {canManage && (
                        <div className='flex justify-end mt-6'>
                            <Button
                                variant='filled'
                                onClick={() => setCreating(true)}
                                disabled={data.data.length >= data.meta.max}
                            >
                                Create schedule
                            </Button>
                        </div>
                    )}
                </>
            )}

            <ScheduleFormModal
                uuid={server.uuid}
                opened={creating}
                onClose={() => setCreating(false)}
                onSaved={s => {
                    setCreating(false)
                    mutate()
                    navigate(`/servers/${server.id}/schedules/${s.id}`)
                }}
            />
        </ServerContentBlock>
    )
}

export default SchedulesContainer
