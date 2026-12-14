import useNotify from '@/util/useNotify'
import { MagnifyingGlassIcon } from '@heroicons/react/20/solid'
import {
    ArrowPathIcon,
    CheckCircleIcon,
    ClipboardDocumentListIcon,
    ClockIcon,
    ExclamationTriangleIcon,
    EyeIcon,
    ServerStackIcon,
    TrashIcon,
} from '@heroicons/react/24/outline'
import { Badge, Modal, Switch } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import useSWR from 'swr'

import {
    FailedJobItem,
    clearServerStatus,
    flushFailedJobs,
    forgetFailedJob,
    getTasks,
    retryFailedJob,
    retryLatestFailedJobs,
} from '@/api/admin/tasks'

import RetryProvisionModal from '@/components/admin/servers/RetryProvisionModal'
import Button from '@/components/elements/Button'
import Card from '@/components/elements/Card'
import PageContentBlock from '@/components/elements/PageContentBlock'
import Spinner from '@/components/elements/Spinner'
import TextInput from '@/components/elements/inputs/TextInput'

type TaskTab = 'failed' | 'horizon' | 'servers'

const TasksContainer = () => {
    const notify = useNotify()
    const [tab, setTab] = useState<TaskTab>('failed')
    const [page, setPage] = useState(1)
    const [search, setSearch] = useState('')
    const [debouncedSearch] = useDebouncedValue(search, 250)
    const [autoRefresh, setAutoRefresh] = useState(true)
    const [busyId, setBusyId] = useState<string | null>(null)
    const [selectedJob, setSelectedJob] = useState<FailedJobItem | null>(null)
    const [retryServer, setRetryServer] = useState<{ id: string; name: string } | null>(null)

    const { data, isValidating, mutate } = useSWR(
        ['admin:tasks', page, debouncedSearch],
        () => getTasks({ page, perPage: 20, search: debouncedSearch }),
        {
            refreshInterval: autoRefresh ? 10000 : 0,
        }
    )

    const handleRetry = async (uuid: string) => {
        setBusyId(uuid)
        try {
            await retryFailedJob(uuid)
            notify({ message: 'Job re-queued for execution.', color: 'green' })
            mutate()
        } catch {
            notify({ message: 'Failed to retry job.', color: 'red' })
        } finally {
            setBusyId(null)
        }
    }

    const handleForget = async (uuid: string) => {
        setBusyId(uuid)
        try {
            await forgetFailedJob(uuid)
            notify({ message: 'Failed job deleted.', color: 'green' })
            mutate()
        } catch {
            notify({ message: 'Failed to delete job.', color: 'red' })
        } finally {
            setBusyId(null)
        }
    }

    const handleRetryLatest = async () => {
        setBusyId('retry-latest')
        try {
            const count = await retryLatestFailedJobs(25)
            notify({
                message: `Re-queued ${count} latest failed jobs.`,
                color: 'green',
            })
            mutate()
        } catch {
            notify({ message: 'Failed to retry jobs.', color: 'red' })
        } finally {
            setBusyId(null)
        }
    }

    const handleFlush = async () => {
        if (!window.confirm('Clear ALL failed jobs from the database?')) return
        setBusyId('flush')
        try {
            await flushFailedJobs()
            notify({ message: 'All failed jobs flushed.', color: 'green' })
            setPage(1)
            mutate()
        } catch {
            notify({ message: 'Failed to flush jobs.', color: 'red' })
        } finally {
            setBusyId(null)
        }
    }

    const handleClearServerStatus = async (serverId: string, name: string) => {
        setBusyId(serverId)
        try {
            await clearServerStatus(serverId)
            notify({
                message: `Cleared stuck status for ${name}.`,
                color: 'green',
            })
            mutate()
        } catch {
            notify({ message: 'Failed to clear status.', color: 'red' })
        } finally {
            setBusyId(null)
        }
    }

    return (
        <PageContentBlock title='Tasks & Queue Monitor'>
            <RetryProvisionModal
                open={Boolean(retryServer)}
                onClose={() => setRetryServer(null)}
                serverId={retryServer?.id ?? null}
                serverName={retryServer?.name}
                onSuccess={() => mutate()}
            />
            <Modal
                opened={Boolean(selectedJob)}
                onClose={() => setSelectedJob(null)}
                title={selectedJob?.short_name || 'Job Details'}
                size='xl'
            >
                {selectedJob && (
                    <div className='space-y-4'>
                        <div className='grid grid-cols-2 gap-3 text-xs'>
                            <div>
                                <p className='dt'>UUID</p>
                                <p className='font-mono text-foreground mt-0.5'>
                                    {selectedJob.uuid}
                                </p>
                            </div>
                            <div>
                                <p className='dt'>Failed At</p>
                                <p className='text-foreground mt-0.5'>
                                    {selectedJob.failed_at}
                                </p>
                            </div>
                        </div>
                        <div>
                            <p className='dt mb-1'>Full Job Class</p>
                            <p className='font-mono text-xs text-foreground break-all'>
                                {selectedJob.display_name}
                            </p>
                        </div>
                        <div>
                            <p className='dt mb-1'>Exception / Stack Trace</p>
                            <pre className='p-3 rounded bg-accent-100 border border-accent-200 text-xs overflow-auto max-h-64 whitespace-pre-wrap text-foreground'>
                                {selectedJob.exception}
                            </pre>
                        </div>
                        <div>
                            <p className='dt mb-1'>Payload</p>
                            <pre className='p-3 rounded bg-accent-100 border border-accent-200 text-xs overflow-auto max-h-48 whitespace-pre-wrap text-foreground'>
                                {JSON.stringify(selectedJob.payload, null, 2)}
                            </pre>
                        </div>
                    </div>
                )}
            </Modal>

            <div className='mb-6 flex flex-wrap items-center justify-between gap-4'>
                <div>
                    <h1 className='text-2xl font-semibold text-foreground'>
                        Tasks & Queue Monitor
                    </h1>
                    <p className='description-small mt-1'>
                        Inspect working queue jobs, failed tasks, and stuck
                        server operations
                    </p>
                </div>

                <div className='flex items-center gap-3'>
                    <div className='flex items-center gap-2 px-3 py-1.5 rounded border border-accent-200 bg-background'>
                        <span className='text-xs font-medium text-accent-600'>
                            Auto-refresh (10s)
                        </span>
                        <Switch
                            size='xs'
                            checked={autoRefresh}
                            onChange={e =>
                                setAutoRefresh(e.currentTarget.checked)
                            }
                        />
                    </div>
                    <Button
                        size='sm'
                        loading={isValidating}
                        onClick={() => mutate()}
                    >
                        <span className='inline-flex items-center gap-1.5'>
                            <ArrowPathIcon className='w-3.5 h-3.5' />
                            <span>Refresh</span>
                        </span>
                    </Button>
                </div>
            </div>

            {!data ? (
                <Spinner />
            ) : (
                <>
                    {/* Summary KPI Row */}
                    <div className='grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6'>
                        <Card className='!p-4 flex items-start justify-between'>
                            <div>
                                <p className='dt'>Queue Workers</p>
                                <p className='text-2xl font-semibold text-foreground mt-1.5'>
                                    {data.summary.horizon_active
                                        ? 'Active'
                                        : 'Offline'}
                                </p>
                                <p className='text-xs text-accent-500 mt-1'>
                                    Horizon supervisor
                                </p>
                            </div>
                            <div
                                className={`p-2 rounded border ${
                                    data.summary.horizon_active
                                        ? 'text-green-600 border-green-500/30 bg-green-500/10'
                                        : 'text-error border-error-light bg-error-lighter'
                                }`}
                            >
                                <CheckCircleIcon className='w-4 h-4' />
                            </div>
                        </Card>

                        <Card className='!p-4 flex items-start justify-between'>
                            <div>
                                <p className='dt'>Pending Jobs</p>
                                <p className='text-2xl font-semibold text-foreground mt-1.5'>
                                    {data.summary.horizon_pending}
                                </p>
                                <p className='text-xs text-accent-500 mt-1'>
                                    {data.summary.horizon_recent} recent tracked
                                </p>
                            </div>
                            <div className='p-2 rounded border border-accent-200 bg-accent-100 text-accent-600'>
                                <ClockIcon className='w-4 h-4' />
                            </div>
                        </Card>

                        <Card className='!p-4 flex items-start justify-between'>
                            <div>
                                <p className='dt'>Failed Jobs</p>
                                <p className='text-2xl font-semibold text-foreground mt-1.5'>
                                    {data.summary.failed_total}
                                </p>
                                <p className='text-xs text-accent-500 mt-1'>
                                    Stored in failed_jobs
                                </p>
                            </div>
                            <div className='p-2 rounded border border-error-light bg-error-lighter text-error'>
                                <ExclamationTriangleIcon className='w-4 h-4' />
                            </div>
                        </Card>

                        <Card className='!p-4 flex items-start justify-between'>
                            <div>
                                <p className='dt'>Server Tasks / Holds</p>
                                <p className='text-2xl font-semibold text-foreground mt-1.5'>
                                    {data.summary.server_tasks}
                                </p>
                                <p className='text-xs text-accent-500 mt-1'>
                                    Non-ready server states
                                </p>
                            </div>
                            <div className='p-2 rounded border border-warning bg-warning-lighter text-warning-dark'>
                                <ServerStackIcon className='w-4 h-4' />
                            </div>
                        </Card>
                    </div>

                    {/* Tab Switcher */}
                    <div className='flex flex-wrap items-center justify-between gap-3 mb-4'>
                        <div className='inline-flex rounded border border-accent-200 bg-background p-1 gap-1'>
                            <button
                                type='button'
                                onClick={() => setTab('failed')}
                                className={`px-3 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                                    tab === 'failed'
                                        ? 'bg-foreground text-background'
                                        : 'text-accent-500 hover:text-foreground bg-transparent'
                                }`}
                            >
                                Failed Jobs ({data.summary.failed_total})
                            </button>
                            <button
                                type='button'
                                onClick={() => setTab('horizon')}
                                className={`px-3 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                                    tab === 'horizon'
                                        ? 'bg-foreground text-background'
                                        : 'text-accent-500 hover:text-foreground bg-transparent'
                                }`}
                            >
                                Recent & Working ({data.horizon_jobs.length})
                            </button>
                            <button
                                type='button'
                                onClick={() => setTab('servers')}
                                className={`px-3 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                                    tab === 'servers'
                                        ? 'bg-foreground text-background'
                                        : 'text-accent-500 hover:text-foreground bg-transparent'
                                }`}
                            >
                                Server States ({data.server_tasks.length})
                            </button>
                        </div>

                        {tab === 'failed' && data.summary.failed_total > 0 && (
                            <div className='flex items-center gap-2'>
                                <Button
                                    size='sm'
                                    loading={busyId === 'retry-latest'}
                                    onClick={handleRetryLatest}
                                >
                                    Retry Latest 25
                                </Button>
                                <Button
                                    size='sm'
                                    color='danger'
                                    variant='outline'
                                    loading={busyId === 'flush'}
                                    onClick={handleFlush}
                                >
                                    Flush All Failed
                                </Button>
                            </div>
                        )}
                    </div>

                    {tab === 'failed' && (
                        <div className='space-y-4'>
                            <TextInput
                                icon={
                                    <MagnifyingGlassIcon className='text-accent-400 w-4 h-4' />
                                }
                                value={search}
                                onChange={e => {
                                    setSearch(e.currentTarget.value)
                                    setPage(1)
                                }}
                                placeholder='Filter failed jobs by class, error, or UUID...'
                            />

                            {data.failed_jobs.items.length === 0 ? (
                                <Card className='text-center py-10'>
                                    <ClipboardDocumentListIcon className='w-9 h-9 mx-auto text-accent-400 mb-2' />
                                    <p className='text-sm text-accent-500'>
                                        No failed jobs found.
                                    </p>
                                </Card>
                            ) : (
                                <div className='space-y-3'>
                                    {data.failed_jobs.items.map(job => (
                                        <Card key={job.uuid} className='!p-4'>
                                            <div className='flex flex-col lg:flex-row lg:items-center justify-between gap-3'>
                                                <div className='min-w-0 flex-1'>
                                                    <div className='flex items-center gap-2 flex-wrap'>
                                                        <span className='font-semibold text-sm text-foreground'>
                                                            {job.short_name}
                                                        </span>
                                                        <Badge
                                                            size='xs'
                                                            color='red'
                                                            radius='sm'
                                                        >
                                                            FAILED
                                                        </Badge>
                                                        <Badge
                                                            size='xs'
                                                            color='gray'
                                                            variant='outline'
                                                        >
                                                            {job.queue}
                                                        </Badge>
                                                        <span className='text-xs text-accent-500'>
                                                            {job.failed_at}
                                                        </span>
                                                    </div>
                                                    <p className='text-xs font-mono text-error mt-1.5 break-all'>
                                                        {job.error_summary}
                                                    </p>
                                                </div>

                                                <div className='flex items-center gap-2 shrink-0'>
                                                    <Button
                                                        size='sm'
                                                        onClick={() =>
                                                            setSelectedJob(job)
                                                        }
                                                    >
                                                        <span className='inline-flex items-center gap-1'>
                                                            <EyeIcon className='w-3.5 h-3.5' />
                                                            <span>Inspect</span>
                                                        </span>
                                                    </Button>
                                                    <Button
                                                        size='sm'
                                                        color='success'
                                                        loading={
                                                            busyId === job.uuid
                                                        }
                                                        onClick={() =>
                                                            handleRetry(
                                                                job.uuid
                                                            )
                                                        }
                                                    >
                                                        Retry
                                                    </Button>
                                                    <Button
                                                        size='sm'
                                                        color='danger'
                                                        variant='outline'
                                                        loading={
                                                            busyId === job.uuid
                                                        }
                                                        onClick={() =>
                                                            handleForget(
                                                                job.uuid
                                                            )
                                                        }
                                                    >
                                                        <TrashIcon className='w-3.5 h-3.5' />
                                                    </Button>
                                                </div>
                                            </div>
                                        </Card>
                                    ))}

                                    {data.failed_jobs.pagination.total_pages >
                                        1 && (
                                        <div className='flex items-center justify-between pt-2'>
                                            <p className='text-xs text-accent-500'>
                                                Page{' '}
                                                {
                                                    data.failed_jobs.pagination
                                                        .current_page
                                                }{' '}
                                                of{' '}
                                                {
                                                    data.failed_jobs.pagination
                                                        .total_pages
                                                }
                                            </p>
                                            <div className='flex gap-2'>
                                                <Button
                                                    size='sm'
                                                    disabled={page <= 1}
                                                    onClick={() =>
                                                        setPage(p => p - 1)
                                                    }
                                                >
                                                    Previous
                                                </Button>
                                                <Button
                                                    size='sm'
                                                    disabled={
                                                        page >=
                                                        data.failed_jobs
                                                            .pagination
                                                            .total_pages
                                                    }
                                                    onClick={() =>
                                                        setPage(p => p + 1)
                                                    }
                                                >
                                                    Next
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {tab === 'horizon' && (
                        <div className='space-y-3'>
                            {data.horizon_jobs.length === 0 ? (
                                <Card className='text-center py-10'>
                                    <p className='text-sm text-accent-500'>
                                        No recent or pending Horizon jobs found.
                                    </p>
                                </Card>
                            ) : (
                                data.horizon_jobs.map(job => (
                                    <Card key={job.id} className='!p-4'>
                                        <div className='flex flex-col sm:flex-row sm:items-center justify-between gap-2'>
                                            <div className='min-w-0'>
                                                <div className='flex items-center gap-2 flex-wrap'>
                                                    <span className='font-semibold text-sm text-foreground'>
                                                        {job.short_name}
                                                    </span>
                                                    <Badge
                                                        size='xs'
                                                        radius='sm'
                                                        color={
                                                            job.status ===
                                                            'completed'
                                                                ? 'green'
                                                                : job.status ===
                                                                    'failed'
                                                                  ? 'red'
                                                                  : 'blue'
                                                        }
                                                    >
                                                        {job.status.toUpperCase()}
                                                    </Badge>
                                                    <Badge
                                                        size='xs'
                                                        color='gray'
                                                        variant='outline'
                                                    >
                                                        {job.queue}
                                                    </Badge>
                                                </div>
                                                <p className='text-xs text-accent-500 mt-1 font-mono'>
                                                    {job.name}
                                                </p>
                                                {job.exception && (
                                                    <p className='text-xs text-error mt-1 break-all'>
                                                        {job.exception}
                                                    </p>
                                                )}
                                            </div>
                                            <div className='text-xs text-accent-500 shrink-0'>
                                                {job.completed_at ||
                                                    job.failed_at ||
                                                    job.created_at}
                                            </div>
                                        </div>
                                    </Card>
                                ))
                            )}
                        </div>
                    )}

                    {tab === 'servers' && (
                        <div className='space-y-3'>
                            {data.server_tasks.length === 0 ? (
                                <Card className='text-center py-10'>
                                    <p className='text-sm text-accent-500'>
                                        All servers are in ready state.
                                    </p>
                                </Card>
                            ) : (
                                data.server_tasks.map(srv => (
                                    <Card key={srv.id} className='!p-4'>
                                        <div className='flex flex-col md:flex-row md:items-center justify-between gap-3'>
                                            <div className='min-w-0'>
                                                <div className='flex items-center gap-2.5 flex-wrap'>
                                                    <Link
                                                        to={`/admin/servers/${srv.id}`}
                                                        className='font-semibold text-sm text-foreground link'
                                                    >
                                                        {srv.name}
                                                    </Link>
                                                    <Badge
                                                        size='sm'
                                                        radius='sm'
                                                        color={
                                                            srv.status.includes(
                                                                'failed'
                                                            )
                                                                ? 'red'
                                                                : srv.status ===
                                                                    'suspended'
                                                                  ? 'orange'
                                                                  : 'blue'
                                                        }
                                                    >
                                                        {srv.status.replace(
                                                            '_',
                                                            ' '
                                                        )}
                                                    </Badge>
                                                </div>
                                                <p className='text-xs text-accent-500 mt-1'>
                                                    {srv.hostname} · VMID #
                                                    {srv.vmid}
                                                    {srv.node
                                                        ? ` · Node: ${srv.node.name}`
                                                        : ''}
                                                    {srv.user
                                                        ? ` · Owner: ${srv.user.email}`
                                                        : ''}
                                                </p>
                                            </div>

                                            <div className='flex items-center gap-2 shrink-0'>
                                                <Link
                                                    to={`/admin/servers/${srv.id}`}
                                                >
                                                    <Button
                                                        size='sm'
                                                        as='span'
                                                    >
                                                        Manage
                                                    </Button>
                                                </Link>
                                                {srv.status !== 'suspended' && (
                                                    <Button
                                                        size='sm'
                                                        variant='filled'
                                                        onClick={() =>
                                                            setRetryServer({
                                                                id: srv.id,
                                                                name: srv.name,
                                                            })
                                                        }
                                                    >
                                                        Retry VM Provision
                                                    </Button>
                                                )}
                                                {srv.status !== 'suspended' && (
                                                    <Button
                                                        size='sm'
                                                        color='danger'
                                                        variant='outline'
                                                        loading={
                                                            busyId === srv.id
                                                        }
                                                        onClick={() =>
                                                            handleClearServerStatus(
                                                                srv.id,
                                                                srv.name
                                                            )
                                                        }
                                                    >
                                                        Clear Stuck Status
                                                    </Button>
                                                )}
                                            </div>
                                        </div>
                                    </Card>
                                ))
                            )}
                        </div>
                    )}
                </>
            )}
        </PageContentBlock>
    )
}

export default TasksContainer
