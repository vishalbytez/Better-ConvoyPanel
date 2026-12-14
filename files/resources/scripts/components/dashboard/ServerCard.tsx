import { hasPermission } from '@/util/permissions'
import { formatBytes, getInitials } from '@/util/helpers'
import useNotify from '@/util/useNotify'
import styled from '@emotion/styled'
import {
    ArrowPathIcon,
    CheckIcon,
    ClipboardDocumentIcon,
    ComputerDesktopIcon,
    PlayIcon,
    StopIcon,
} from '@heroicons/react/24/outline'
import { Avatar, Badge, Tooltip } from '@mantine/core'
import { MouseEvent, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import tw from 'twin.macro'

import { ServerBuild } from '@/api/server/getServer'
import getState, { ServerStateData } from '@/api/server/getState'
import updateStatus, { PowerAction } from '@/api/server/updateState'

interface Props {
    server: ServerBuild
    compact?: boolean
    onActionComplete?: () => void
}

export const Dt = styled.dt`
    ${tw`text-accent-500 font-medium text-xs`}
`

export const Dd = styled.dt`
    ${tw`text-sm text-foreground font-medium`}
`

const ServerCard = ({ server, compact = false }: Props) => {
    const { t: tStrings } = useTranslation('strings')
    const navigate = useNavigate()
    const notify = useNotify()
    const [liveState, setLiveState] = useState<ServerStateData | null>(null)
    const [copied, setCopied] = useState(false)
    const [powerLoading, setPowerLoading] = useState<PowerAction | null>(null)

    const memory = useMemo(
        () => formatBytes(server.limits.memory, 0),
        [server.limits.memory]
    )
    const disk = useMemo(
        () => formatBytes(server.limits.disk, 0),
        [server.limits.disk]
    )

    const primaryIp = useMemo(() => {
        const v4 = server.limits.addresses.ipv4[0]?.address
        const v6 = server.limits.addresses.ipv6[0]?.address
        return v4 || v6 || null
    }, [server.limits.addresses])

    useEffect(() => {
        if (server.status !== null) return

        let mounted = true
        const fetchState = () => {
            getState(server.uuid)
                .then(data => {
                    if (mounted) setLiveState(data)
                })
                .catch(() => {})
        }

        fetchState()
        const timer = setInterval(fetchState, 15000)

        return () => {
            mounted = false
            clearInterval(timer)
        }
    }, [server.uuid, server.status])

    const handleCopyIp = (e: MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        if (!primaryIp) return
        navigator.clipboard?.writeText(primaryIp).then(() => {
            setCopied(true)
            notify({
                message: `Copied ${primaryIp}`,
                color: 'green',
            })
            setTimeout(() => setCopied(false), 1800)
        })
    }

    const handlePower = (e: MouseEvent, action: PowerAction) => {
        e.preventDefault()
        e.stopPropagation()
        if (powerLoading) return
        setPowerLoading(action)
        updateStatus(server.uuid, action)
            .then(() => {
                notify({
                    message: `Sent ${action} signal to ${server.name}`,
                    color: 'green',
                })
                setTimeout(() => {
                    getState(server.uuid)
                        .then(setLiveState)
                        .catch(() => {})
                }, 1500)
            })
            .catch(() => {
                notify({
                    message: `Failed to ${action} ${server.name}`,
                    color: 'red',
                })
            })
            .finally(() => setPowerLoading(null))
    }

    const handleConsole = (e: MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        navigate(`/servers/${server.uuid}/display`)
    }

    const renderStatusBadge = () => {
        if (server.status === 'suspended') {
            return (
                <Badge color='orange' radius='sm' size='sm'>
                    {tStrings('suspended')}
                </Badge>
            )
        }
        if (server.status) {
            return (
                <Badge color='gray' radius='sm' size='sm'>
                    {server.status.replace('_', ' ')}
                </Badge>
            )
        }
        if (!liveState) {
            return (
                <span className='inline-flex items-center gap-1.5 text-xs text-accent-400'>
                    <span className='w-2 h-2 rounded-full bg-accent-300 animate-pulse' />
                    Checking
                </span>
            )
        }
        const isRunning = liveState.state === 'running'
        return (
            <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium border ${
                    isRunning
                        ? 'text-green-600 dark:text-green-400 border-green-500/30 bg-green-500/10'
                        : 'text-red-600 dark:text-red-400 border-red-500/30 bg-red-500/10'
                }`}
            >
                <span
                    className={`w-1.5 h-1.5 rounded-full ${
                        isRunning ? 'bg-green-500' : 'bg-red-500'
                    }`}
                />
                {isRunning ? 'Running' : 'Stopped'}
            </span>
        )
    }

    const cpuPercent = liveState
        ? Math.min(100, Math.round(liveState.cpuUsed * 100))
        : 0
    const memPercent =
        liveState && liveState.memoryTotal > 0
            ? Math.min(
                  100,
                  Math.round(
                      (liveState.memoryUsed / liveState.memoryTotal) * 100
                  )
              )
            : 0

    if (compact) {
        return (
            <Link
                to={`/servers/${server.id}`}
                className='group flex flex-col md:flex-row md:items-center justify-between gap-4 bg-background p-4 border border-accent-200 hover:border-foreground/40 rounded-lg shadow-light dark:shadow-none transition-all'
            >
                <div className='flex items-center gap-3 min-w-0 flex-1'>
                    <Avatar color='blue' size='md' radius='xl'>
                        {getInitials(server.name, ' ', 2)}
                    </Avatar>
                    <div className='min-w-0 flex-1'>
                        <div className='flex items-center gap-2.5 flex-wrap'>
                            <p className='font-semibold text-foreground truncate'>
                                {server.name}
                            </p>
                            {!server.isOwner && !server.permissions.includes('*') && (
                                <span className='px-1.5 py-0.5 rounded border border-accent-200 text-[10px] font-medium text-accent-500 shrink-0'>
                                    Shared
                                </span>
                            )}
                            {renderStatusBadge()}
                        </div>
                        <p className='text-xs text-accent-500 truncate mt-0.5'>
                            {server.hostname}
                            {primaryIp ? ` · ${primaryIp}` : ''}
                        </p>
                    </div>
                </div>

                <div className='flex flex-wrap items-center gap-6 text-xs'>
                    <div>
                        <Dt>{tStrings('cpu')}</Dt>
                        <Dd>
                            {server.limits.cpu} Cores
                            {liveState ? ` (${cpuPercent}%)` : ''}
                        </Dd>
                    </div>
                    <div>
                        <Dt>{tStrings('memory')}</Dt>
                        <Dd>
                            {memory.size} {memory.unit}
                        </Dd>
                    </div>
                    <div>
                        <Dt>{tStrings('disk')}</Dt>
                        <Dd>
                            {disk.size} {disk.unit}
                        </Dd>
                    </div>
                </div>

                <div className='flex items-center gap-1.5 shrink-0'>
                    {primaryIp && (
                        <Tooltip label='Copy IP'>
                            <button
                                type='button'
                                onClick={handleCopyIp}
                                className='p-2 rounded border border-accent-200 text-accent-500 hover:text-foreground hover:border-foreground bg-background transition-colors cursor-pointer'
                            >
                                {copied ? (
                                    <CheckIcon className='w-4 h-4 text-green-500' />
                                ) : (
                                    <ClipboardDocumentIcon className='w-4 h-4' />
                                )}
                            </button>
                        </Tooltip>
                    )}
                    {server.status === null && (
                        <Tooltip label='Open Console'>
                            <button
                                type='button'
                                onClick={handleConsole}
                                className='p-2 rounded border border-accent-200 text-accent-500 hover:text-foreground hover:border-foreground bg-background transition-colors cursor-pointer'
                            >
                                <ComputerDesktopIcon className='w-4 h-4' />
                            </button>
                        </Tooltip>
                    )}
                </div>
            </Link>
        )
    }

    return (
        <Link
            to={`/servers/${server.id}`}
            className='group flex flex-col justify-between overflow-hidden bg-background p-5 shadow-light hover:shadow-lg border border-accent-200 hover:border-foreground/40 dark:shadow-none dark:hover:shadow-none transition-all rounded-lg'
        >
            <div>
                <div className='flex items-start justify-between gap-3'>
                    <div className='flex items-center gap-3 min-w-0'>
                        <Avatar color='blue' size='md' radius='xl'>
                            {getInitials(server.name, ' ', 2)}
                        </Avatar>
                        <div className='min-w-0'>
                            <div className='flex items-center gap-2 min-w-0'>
                                <p className='font-semibold text-foreground truncate group-hover:underline'>
                                    {server.name}
                                </p>
                                {!server.isOwner && !server.permissions.includes('*') && (
                                <span className='px-1.5 py-0.5 rounded border border-accent-200 text-[10px] font-medium text-accent-500 shrink-0'>
                                    Shared
                                </span>
                            )}
                            </div>
                            <p className='text-xs text-accent-500 truncate'>
                                {server.hostname}
                            </p>
                        </div>
                    </div>
                    <div className='shrink-0'>{renderStatusBadge()}</div>
                </div>

                {primaryIp && (
                    <div className='mt-3 flex items-center justify-between px-2.5 py-1.5 rounded bg-accent-100 border border-accent-200'>
                        <span className='text-xs font-mono text-foreground truncate'>
                            {primaryIp}
                        </span>
                        <button
                            type='button'
                            onClick={handleCopyIp}
                            className='ml-2 inline-flex items-center gap-1 text-[11px] font-medium text-accent-500 hover:text-foreground bg-transparent cursor-pointer shrink-0'
                        >
                            {copied ? (
                                <>
                                    <CheckIcon className='w-3.5 h-3.5 text-green-500' />
                                    <span className='text-green-500'>Copied</span>
                                </>
                            ) : (
                                <>
                                    <ClipboardDocumentIcon className='w-3.5 h-3.5' />
                                    <span>Copy</span>
                                </>
                            )}
                        </button>
                    </div>
                )}

                <div className='grid grid-cols-3 gap-3 mt-4'>
                    <div>
                        <Dt>{tStrings('cpu')}</Dt>
                        <Dd>{server.limits.cpu} vCPU</Dd>
                    </div>
                    <div>
                        <Dt>{tStrings('memory')}</Dt>
                        <Dd>
                            {memory.size} {memory.unit}
                        </Dd>
                    </div>
                    <div>
                        <Dt>{tStrings('disk')}</Dt>
                        <Dd>
                            {disk.size} {disk.unit}
                        </Dd>
                    </div>
                </div>

                {liveState && liveState.state === 'running' && (
                    <div className='mt-3 space-y-1.5'>
                        <div className='flex items-center justify-between text-[11px] text-accent-500'>
                            <span>CPU {cpuPercent}%</span>
                            <span>RAM {memPercent}%</span>
                        </div>
                        <div className='grid grid-cols-2 gap-2'>
                            <div className='h-1.5 rounded-full bg-accent-200 overflow-hidden'>
                                <div
                                    className='h-full bg-foreground transition-all'
                                    style={{ width: `${cpuPercent}%` }}
                                />
                            </div>
                            <div className='h-1.5 rounded-full bg-accent-200 overflow-hidden'>
                                <div
                                    className='h-full bg-accent-500 transition-all'
                                    style={{ width: `${memPercent}%` }}
                                />
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {server.status === null && (
                <div className='mt-4 pt-3 border-t border-accent-200 flex items-center justify-between gap-2'>
                    <div className='flex items-center gap-1.5'>
                        <Tooltip label='Start'>
                            <button
                                type='button'
                                disabled={
                                    !liveState ||
                                    liveState.state === 'running' ||
                                    Boolean(powerLoading) ||
                                    !hasPermission(server.permissions, 'power.start')
                                }
                                onClick={e => handlePower(e, 'start')}
                                className='p-1.5 rounded border border-accent-200 text-green-600 hover:bg-green-500/10 disabled:opacity-40 disabled:cursor-not-allowed bg-background transition-colors cursor-pointer'
                            >
                                <PlayIcon className='w-3.5 h-3.5' />
                            </button>
                        </Tooltip>
                        <Tooltip label='Restart'>
                            <button
                                type='button'
                                disabled={
                                    liveState?.state !== 'running' ||
                                    Boolean(powerLoading) ||
                                    !hasPermission(server.permissions, 'power.restart')
                                }
                                onClick={e => handlePower(e, 'restart')}
                                className='p-1.5 rounded border border-accent-200 text-foreground hover:bg-accent-100 disabled:opacity-40 disabled:cursor-not-allowed bg-background transition-colors cursor-pointer'
                            >
                                <ArrowPathIcon className='w-3.5 h-3.5' />
                            </button>
                        </Tooltip>
                        <Tooltip label='Shutdown'>
                            <button
                                type='button'
                                disabled={
                                    liveState?.state !== 'running' ||
                                    Boolean(powerLoading) ||
                                    !hasPermission(server.permissions, 'power.stop')
                                }
                                onClick={e => handlePower(e, 'shutdown')}
                                className='p-1.5 rounded border border-accent-200 text-red-600 hover:bg-red-500/10 disabled:opacity-40 disabled:cursor-not-allowed bg-background transition-colors cursor-pointer'
                            >
                                <StopIcon className='w-3.5 h-3.5' />
                            </button>
                        </Tooltip>
                    </div>

                    <button
                        type='button'
                        onClick={handleConsole}
                        className='inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-accent-200 text-xs font-medium text-accent-600 hover:text-foreground hover:border-foreground bg-background transition-colors cursor-pointer'
                    >
                        <ComputerDesktopIcon className='w-3.5 h-3.5' />
                        <span>Console</span>
                    </button>
                </div>
            )}
        </Link>
    )
}

export default ServerCard
