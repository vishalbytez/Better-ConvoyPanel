import { AdminServerContext } from '@/state/admin/server'
import { convertTimeToSmallest, formatBytes } from '@/util/helpers'
import useNotify from '@/util/useNotify'
import {
    ArrowPathIcon,
    BoltIcon,
    CheckIcon,
    ClipboardDocumentIcon,
    CommandLineIcon,
    ComputerDesktopIcon,
    EyeIcon,
    NoSymbolIcon,
    PlayIcon,
    PowerIcon,
    UserIcon,
} from '@heroicons/react/24/outline'
import { Badge } from '@mantine/core'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import {
    AdminPowerAction,
    getAdminServerState,
    sendAdminServerPower,
} from '@/api/admin/servers/adminServerActions'
import { getServer as getFullServer } from '@/api/admin/servers/getServer'
import suspendServer from '@/api/admin/servers/suspendServer'
import unsuspendServer from '@/api/admin/servers/unsuspendServer'
import { clearServerStatus } from '@/api/admin/tasks'
import { impersonateUser } from '@/api/admin/users/impersonateUser'
import { ServerStateData } from '@/api/server/getState'

import Button from '@/components/elements/Button'
import Card from '@/components/elements/Card'

import RetryProvisionModal from '@/components/admin/servers/RetryProvisionModal'
import ServerContentBlock from '@/components/admin/servers/ServerContentBlock'

const ServerOverviewContainer = () => {
    const server = AdminServerContext.useStoreState(state => state.server.data!)
    const setServer = AdminServerContext.useStoreActions(
        actions => actions.server.setServer
    )
    const { t } = useTranslation('admin.servers.overview')
    const { t: tStrings } = useTranslation('strings')
    const notify = useNotify()

    const [liveState, setLiveState] = useState<ServerStateData | null>(null)
    const [powerLoading, setPowerLoading] = useState<AdminPowerAction | null>(
        null
    )
    const [actionLoading, setActionLoading] = useState<string | null>(null)
    const [copiedIp, setCopiedIp] = useState<string | null>(null)
    const [retryOpen, setRetryOpen] = useState(false)
    const [meta, setMeta] = useState<{
        user?: { id: number; name: string; email: string }
        node?: { id: number; name: string }
    }>({})

    useEffect(() => {
        getFullServer(server.id, ['user', 'node'])
            .then(full =>
                setMeta({
                    user: full.user
                        ? {
                              id: full.user.id,
                              name: full.user.name,
                              email: full.user.email,
                          }
                        : undefined,
                    node: full.node
                        ? { id: full.node.id, name: full.node.name }
                        : undefined,
                })
            )
            .catch(() => {})
    }, [server.id])

    useEffect(() => {
        let mounted = true
        const poll = () => {
            getAdminServerState(server.id)
                .then(data => {
                    if (mounted) setLiveState(data)
                })
                .catch(() => {})
        }
        poll()
        const timer = setInterval(poll, 3000)
        return () => {
            mounted = false
            clearInterval(timer)
        }
    }, [server.id])

    const memory = useMemo(
        () => formatBytes(server.limits.memory, 0),
        [server.limits.memory]
    )
    const disk = useMemo(
        () => formatBytes(server.limits.disk, 0),
        [server.limits.disk]
    )
    const addresses = useMemo(
        () => [
            ...server.limits.addresses.ipv4,
            ...server.limits.addresses.ipv6,
        ],
        [server.limits.addresses]
    )

    const handlePower = async (action: AdminPowerAction) => {
        setPowerLoading(action)
        try {
            await sendAdminServerPower(server.id, action)
            notify({
                message: `Sent ${action} command to ${server.name}.`,
                color: 'green',
            })
        } catch {
            notify({
                message: `Failed to send ${action} command.`,
                color: 'red',
            })
        } finally {
            setPowerLoading(null)
        }
    }

    const handleSuspendToggle = async () => {
        const isSuspended = server.status === 'suspended'
        setActionLoading('suspend')
        try {
            if (isSuspended) {
                await unsuspendServer(server.id)
                setServer({ ...server, status: null })
                notify({ message: 'Server unsuspended.', color: 'green' })
            } else {
                await suspendServer(server.id)
                setServer({ ...server, status: 'suspended' })
                notify({ message: 'Server suspended.', color: 'green' })
            }
        } catch {
            notify({
                message: 'Failed to update suspension status.',
                color: 'red',
            })
        } finally {
            setActionLoading(null)
        }
    }

    const handleClearStatus = async () => {
        setActionLoading('clear')
        try {
            await clearServerStatus(server.id)
            setServer({ ...server, status: null })
            notify({ message: 'Server status cleared.', color: 'green' })
        } catch {
            notify({ message: 'Failed to clear server status.', color: 'red' })
        } finally {
            setActionLoading(null)
        }
    }

    const handleImpersonateOwner = async () => {
        setActionLoading('impersonate')
        try {
            await impersonateUser(server.userId, `/servers/${server.id}`)
        } catch {
            setActionLoading(null)
            notify({
                message: 'Failed to impersonate server owner.',
                color: 'red',
            })
        }
    }

    const copyValue = (val: string) => {
        navigator.clipboard?.writeText(val).then(() => {
            setCopiedIp(val)
            notify({ message: `Copied ${val}`, color: 'green' })
            setTimeout(() => setCopiedIp(null), 1500)
        })
    }

    const isRunning = liveState?.state === 'running'
    const cpuPercent = liveState
        ? Math.min(100, Math.round(liveState.cpuUsed * 100))
        : 0
    const liveMem = formatBytes(liveState?.memoryUsed || 0)
    const uptime = convertTimeToSmallest(liveState?.uptime || 0)

    return (
        <ServerContentBlock title={tStrings('overview')}>
            <RetryProvisionModal
                open={retryOpen}
                onClose={() => setRetryOpen(false)}
                serverId={server.id}
                serverName={server.name}
                onSuccess={res =>
                    setServer({
                        ...server,
                        vmid: res.vmid,
                        status: 'installing',
                    })
                }
            />
            <div className='space-y-6'>
                {/* Hero Command Card */}
                <Card className='!p-5'>
                    <div className='flex flex-col xl:flex-row xl:items-center justify-between gap-4'>
                        <div className='min-w-0'>
                            <div className='flex items-center gap-2.5 flex-wrap'>
                                <h1 className='text-xl font-semibold text-foreground'>
                                    {server.name}
                                </h1>
                                {liveState && (
                                    <Badge
                                        color={isRunning ? 'green' : 'red'}
                                        radius='sm'
                                    >
                                        {isRunning ? 'RUNNING' : 'STOPPED'}
                                    </Badge>
                                )}
                                {server.status && (
                                    <Badge
                                        color={
                                            server.status === 'suspended'
                                                ? 'orange'
                                                : 'blue'
                                        }
                                        radius='sm'
                                    >
                                        {server.status.toUpperCase()}
                                    </Badge>
                                )}
                            </div>
                            <div className='flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-accent-500 mt-1.5'>
                                <span className='font-mono text-foreground'>
                                    {server.hostname}
                                </span>
                                <span>·</span>
                                <span>VMID #{server.vmid}</span>
                                <span>·</span>
                                <Link
                                    to={`/admin/nodes/${server.nodeId}`}
                                    className='link text-foreground'
                                >
                                    Node: {meta.node?.name || `#${server.nodeId}`}
                                </Link>
                                <span>·</span>
                                <Link
                                    to={`/admin/users/${server.userId}/settings`}
                                    className='link text-foreground'
                                >
                                    Owner:{' '}
                                    {meta.user?.email || `User #${server.userId}`}
                                </Link>
                            </div>
                        </div>

                        <div className='flex flex-wrap items-center gap-2 shrink-0'>
                            <Link to={`/servers/${server.id}`}>
                                <Button as='span' variant='filled' size='sm'>
                                    <span className='inline-flex items-center gap-1.5'>
                                        <EyeIcon className='w-3.5 h-3.5' />
                                        <span>{t('enter_server_console')}</span>
                                    </span>
                                </Button>
                            </Link>
                            <Button
                                size='sm'
                                loading={actionLoading === 'impersonate'}
                                onClick={handleImpersonateOwner}
                            >
                                <span className='inline-flex items-center gap-1.5'>
                                    <UserIcon className='w-3.5 h-3.5' />
                                    <span>View as Owner</span>
                                </span>
                            </Button>
                            <Button
                                size='sm'
                                color={
                                    server.status === 'suspended'
                                        ? 'success'
                                        : 'danger'
                                }
                                variant='outline'
                                loading={actionLoading === 'suspend'}
                                onClick={handleSuspendToggle}
                            >
                                <span className='inline-flex items-center gap-1.5'>
                                    <NoSymbolIcon className='w-3.5 h-3.5' />
                                    <span>
                                        {server.status === 'suspended'
                                            ? 'Unsuspend'
                                            : 'Suspend'}
                                    </span>
                                </span>
                            </Button>
                            <Button
                                size='sm'
                                color={
                                    server.status === 'install_failed' ||
                                    server.status === 'installing'
                                        ? 'danger'
                                        : 'accent'
                                }
                                onClick={() => setRetryOpen(true)}
                            >
                                <span className='inline-flex items-center gap-1.5'>
                                    <ArrowPathIcon className='w-3.5 h-3.5' />
                                    <span>Retry / Re-Provision VM</span>
                                </span>
                            </Button>
                            {server.status && server.status !== 'suspended' && (
                                <Button
                                    size='sm'
                                    color='danger'
                                    loading={actionLoading === 'clear'}
                                    onClick={handleClearStatus}
                                >
                                    Clear Status
                                </Button>
                            )}
                        </div>
                    </div>
                </Card>

                {/* Live Telemetry & Power Bar */}
                <div className='grid grid-cols-1 lg:grid-cols-12 gap-6'>
                    <Card className='lg:col-span-7 !p-5'>
                        <div className='flex items-center justify-between mb-4'>
                            <h5 className='h5'>Live Power & Console</h5>
                            <span className='text-xs text-accent-500'>
                                Direct Proxmox control
                            </span>
                        </div>
                        <div className='flex flex-wrap gap-2.5'>
                            <Button
                                color='success'
                                variant='filled'
                                loading={powerLoading === 'start'}
                                disabled={
                                    !liveState ||
                                    isRunning ||
                                    Boolean(powerLoading)
                                }
                                onClick={() => handlePower('start')}
                            >
                                <span className='inline-flex items-center gap-1.5'>
                                    <PlayIcon className='w-4 h-4' />
                                    <span>Start</span>
                                </span>
                            </Button>
                            <Button
                                loading={powerLoading === 'restart'}
                                disabled={!isRunning || Boolean(powerLoading)}
                                onClick={() => handlePower('restart')}
                            >
                                <span className='inline-flex items-center gap-1.5'>
                                    <ArrowPathIcon className='w-4 h-4' />
                                    <span>Restart</span>
                                </span>
                            </Button>
                            <Button
                                color='danger'
                                variant='filled'
                                loading={powerLoading === 'shutdown'}
                                disabled={!isRunning || Boolean(powerLoading)}
                                onClick={() => handlePower('shutdown')}
                            >
                                <span className='inline-flex items-center gap-1.5'>
                                    <PowerIcon className='w-4 h-4' />
                                    <span>Shutdown</span>
                                </span>
                            </Button>
                            <Button
                                color='danger'
                                variant='outline'
                                loading={powerLoading === 'kill'}
                                disabled={
                                    !liveState ||
                                    !isRunning ||
                                    Boolean(powerLoading)
                                }
                                onClick={() => handlePower('kill')}
                            >
                                <span className='inline-flex items-center gap-1.5'>
                                    <BoltIcon className='w-4 h-4' />
                                    <span>Kill</span>
                                </span>
                            </Button>
                        </div>

                        <div className='flex flex-wrap gap-2.5 mt-4 pt-4 border-t border-accent-200'>
                            <Button
                                size='sm'
                                onClick={() =>
                                    window.open(
                                        `/servers/${server.uuid}/terminal?type=novnc`,
                                        '_blank'
                                    )
                                }
                            >
                                <span className='inline-flex items-center gap-1.5'>
                                    <ComputerDesktopIcon className='w-4 h-4' />
                                    <span>Launch noVNC</span>
                                </span>
                            </Button>
                            <Button
                                size='sm'
                                onClick={() =>
                                    window.open(
                                        `/servers/${server.uuid}/terminal?type=xtermjs`,
                                        '_blank'
                                    )
                                }
                            >
                                <span className='inline-flex items-center gap-1.5'>
                                    <CommandLineIcon className='w-4 h-4' />
                                    <span>Launch xTerm.js</span>
                                </span>
                            </Button>
                        </div>
                    </Card>

                    <Card className='lg:col-span-5 !p-5'>
                        <h5 className='h5 mb-4'>Live Usage & Quotas</h5>
                        <div className='grid grid-cols-2 gap-4'>
                            <div>
                                <p className='dt'>CPU Usage</p>
                                <p className='text-xl font-semibold text-foreground mt-1'>
                                    {liveState ? `${cpuPercent}%` : '-'}
                                </p>
                                <p className='text-xs text-accent-500'>
                                    {server.limits.cpu} vCPU allocated
                                </p>
                            </div>
                            <div>
                                <p className='dt'>Memory Usage</p>
                                <p className='text-xl font-semibold text-foreground mt-1'>
                                    {liveState
                                        ? `${liveMem.size} ${liveMem.unit}`
                                        : '-'}
                                </p>
                                <p className='text-xs text-accent-500'>
                                    of {memory.size} {memory.unit}
                                </p>
                            </div>
                            <div>
                                <p className='dt'>Uptime</p>
                                <p className='text-xl font-semibold text-foreground mt-1'>
                                    {liveState
                                        ? `${Math.floor(uptime.time)} ${uptime.unit}`
                                        : '-'}
                                </p>
                            </div>
                            <div>
                                <p className='dt'>Disk / Backups</p>
                                <p className='text-xl font-semibold text-foreground mt-1'>
                                    {disk.size} {disk.unit}
                                </p>
                                <p className='text-xs text-accent-500'>
                                    Backups:{' '}
                                    {server.limits.backups ?? 'Unlimited'}
                                </p>
                            </div>
                        </div>
                    </Card>
                </div>

                {/* Network Allocations */}
                <Card className='!p-5'>
                    <div className='flex items-center justify-between mb-3'>
                        <h5 className='h5'>Assigned Network IPs</h5>
                        <span className='text-xs text-accent-500 font-mono'>
                            UUID: {server.uuid}
                        </span>
                    </div>
                    {addresses.length === 0 ? (
                        <p className='text-sm text-accent-500'>
                            No IP addresses assigned.
                        </p>
                    ) : (
                        <div className='divide-y divide-accent-200'>
                            {addresses.map(ip => (
                                <div
                                    key={ip.id}
                                    className='py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm'
                                >
                                    <div className='flex items-center gap-2.5'>
                                        <Badge
                                            size='xs'
                                            color={
                                                ip.type === 'ipv4'
                                                    ? 'blue'
                                                    : 'grape'
                                            }
                                        >
                                            {ip.type.toUpperCase()}
                                        </Badge>
                                        <button
                                            type='button'
                                            onClick={() =>
                                                copyValue(ip.address)
                                            }
                                            className='inline-flex items-center gap-1.5 font-mono font-semibold text-foreground hover:text-foreground bg-transparent cursor-pointer'
                                        >
                                            <span>
                                                {ip.address}/{ip.cidr}
                                            </span>
                                            {copiedIp === ip.address ? (
                                                <CheckIcon className='w-3.5 h-3.5 text-green-500' />
                                            ) : (
                                                <ClipboardDocumentIcon className='w-3.5 h-3.5 text-accent-400' />
                                            )}
                                        </button>
                                    </div>
                                    <div className='text-xs text-accent-500 font-mono'>
                                        GW: {ip.gateway}
                                        {ip.macAddress
                                            ? ` · MAC: ${ip.macAddress}`
                                            : ''}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </Card>
            </div>
        </ServerContentBlock>
    )
}

export default ServerOverviewContainer
