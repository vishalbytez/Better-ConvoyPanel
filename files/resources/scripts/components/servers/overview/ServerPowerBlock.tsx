import { ServerContext } from '@/state/server'
import { formatBytes } from '@/util/helpers'
import { hasPermission } from '@/util/permissions'
import useNotify from '@/util/useNotify'
import {
    ArrowPathIcon,
    BoltIcon,
    ComputerDesktopIcon,
    FolderOpenIcon,
    PlayIcon,
    PowerIcon,
} from '@heroicons/react/24/outline'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import updateStatus, { PowerAction } from '@/api/server/updateState'

import Button from '@/components/elements/Button'
import Card from '@/components/elements/Card'

const ServerPowerBlock = () => {
    const { t } = useTranslation('server.overview')
    const navigate = useNavigate()
    const server = ServerContext.useStoreState(state => state.server.data!)
    const state = ServerContext.useStoreState(state => state.status.data?.state)
    const notify = useNotify()
    const [loadingAction, setLoadingAction] = useState<PowerAction | null>(null)

    const memory = useMemo(() => formatBytes(server.limits.memory, 0), [server.limits.memory])
    const disk = useMemo(() => formatBytes(server.limits.disk, 0), [server.limits.disk])

    const update = (action: PowerAction) => {
        if (loadingAction) return
        setLoadingAction(action)
        updateStatus(server.uuid, action)
            .then(() => {
                notify({
                    message: `Power action "${action}" sent.`,
                    color: 'green',
                })
            })
            .catch(() => {
                notify({
                    message: `Failed to send "${action}" command.`,
                    color: 'red',
                })
            })
            .finally(() => setLoadingAction(null))
    }

    const isRunning = state === 'running'
    const can = (p: string) => hasPermission(server.permissions, p)

    return (
        <Card className='!p-5'>
            <div className='flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4'>
                <div className='min-w-0'>
                    <div className='flex flex-wrap items-center gap-2.5'>
                        <span
                            className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                                isRunning
                                    ? 'bg-emerald-500'
                                    : state === 'stopped'
                                      ? 'bg-rose-500'
                                      : 'bg-amber-500 animate-pulse'
                            }`}
                        />
                        <h1 className='text-xl font-semibold text-foreground truncate'>
                            {server.name}
                        </h1>
                        <span className='px-2 py-0.5 rounded bg-accent-100 border border-accent-200 text-[11px] font-mono text-accent-500'>
                            {isRunning ? 'Online' : state ? state : 'Checking…'}
                        </span>
                    </div>
                    <p className='text-xs text-accent-500 mt-1 font-mono'>
                        {server.hostname} · {server.limits.cpu} vCPU · {memory.size} {memory.unit} RAM · {disk.size} {disk.unit} Disk
                    </p>
                </div>

                <div className='flex flex-wrap items-center gap-2'>
                    <Button
                        size='sm'
                        color='success'
                        loading={loadingAction === 'start'}
                        disabled={isRunning || Boolean(loadingAction) || !can('power.start')}
                        onClick={() => update('start')}
                    >
                        <span className='inline-flex items-center gap-1.5'>
                            <PlayIcon className='w-3.5 h-3.5' />
                            <span>{t('power_actions.start')}</span>
                        </span>
                    </Button>
                    <Button
                        size='sm'
                        variant='outline'
                        loading={loadingAction === 'restart'}
                        disabled={!isRunning || Boolean(loadingAction) || !can('power.restart')}
                        onClick={() => update('restart')}
                    >
                        <span className='inline-flex items-center gap-1.5'>
                            <ArrowPathIcon className='w-3.5 h-3.5' />
                            <span>{t('power_actions.restart')}</span>
                        </span>
                    </Button>
                    <Button
                        size='sm'
                        color='danger'
                        variant='outline'
                        loading={loadingAction === 'shutdown'}
                        disabled={!isRunning || Boolean(loadingAction) || !can('power.stop')}
                        onClick={() => update('shutdown')}
                    >
                        <span className='inline-flex items-center gap-1.5'>
                            <PowerIcon className='w-3.5 h-3.5' />
                            <span>{t('power_actions.shutdown')}</span>
                        </span>
                    </Button>
                    <Button
                        size='sm'
                        color='danger'
                        variant='outline'
                        loading={loadingAction === 'kill'}
                        disabled={!isRunning || Boolean(loadingAction) || !can('power.stop')}
                        onClick={() => update('kill')}
                        title='Force stop (like pulling the power cable)'
                    >
                        <span className='inline-flex items-center gap-1.5'>
                            <BoltIcon className='w-3.5 h-3.5' />
                            <span>Kill</span>
                        </span>
                    </Button>

                    <span className='hidden sm:inline-block h-5 w-px bg-accent-200 mx-0.5' />

                    <Button
                        size='sm'
                        disabled={!can('console')}
                        onClick={() => navigate(`/servers/${server.uuid}/display`)}
                    >
                        <span className='inline-flex items-center gap-1.5'>
                            <ComputerDesktopIcon className='w-3.5 h-3.5' />
                            <span>Display</span>
                        </span>
                    </Button>
                    <Button
                        size='sm'
                        variant='outline'
                        disabled={!can('files.read')}
                        onClick={() => navigate(`/servers/${server.uuid}/files`)}
                    >
                        <span className='inline-flex items-center gap-1.5'>
                            <FolderOpenIcon className='w-3.5 h-3.5' />
                            <span>Files</span>
                        </span>
                    </Button>
                </div>
            </div>
        </Card>
    )
}

export default ServerPowerBlock
