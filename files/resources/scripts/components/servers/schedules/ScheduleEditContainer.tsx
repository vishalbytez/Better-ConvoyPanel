import { ServerContext } from '@/state/server'
import { usePermission } from '@/util/permissions'
import useNotify from '@/util/useNotify'
import {
    ArchiveBoxIcon,
    ArrowLeftIcon,
    ArrowPathIcon,
    BoltIcon,
    PencilSquareIcon,
    PlayIcon,
    PowerIcon,
    TrashIcon,
} from '@heroicons/react/24/outline'
import { Modal } from '@mantine/core'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import useSWR from 'swr'

import { httpErrorToHuman } from '@/api/http'
import { ScheduleTask, deleteSchedule, deleteTask, getSchedules, runSchedule } from '@/api/server/schedules'

import Button from '@/components/elements/Button'
import Card from '@/components/elements/Card'
import Spinner from '@/components/elements/Spinner'
import ServerContentBlock from '@/components/servers/ServerContentBlock'
import {
    CronRow,
    ScheduleFormModal,
    StatusPill,
    TaskFormModal,
    formatDate,
} from '@/components/servers/schedules/ScheduleParts'

const taskIcon = (action: string) =>
    action === 'backup'
        ? ArchiveBoxIcon
        : action === 'restart'
          ? ArrowPathIcon
          : action === 'start'
            ? PlayIcon
            : action === 'stop'
              ? BoltIcon
              : PowerIcon

const offsetText = (seconds: number) =>
    seconds >= 60
        ? `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} s` : ''}`
        : `${seconds} seconds`

const ScheduleEditContainer = () => {
    const server = ServerContext.useStoreState(state => state.server.data!)
    const { scheduleId } = useParams<{ scheduleId: string }>()
    const canManage = usePermission('schedules.manage')
    const navigate = useNavigate()
    const notify = useNotify()

    const { data, mutate } = useSWR(['server:schedules', server.uuid], () => getSchedules(server.uuid), {
        refreshInterval: 10000,
    })
    const schedule = data?.data.find(s => String(s.id) === scheduleId)

    const [editing, setEditing] = useState(false)
    const [taskModal, setTaskModal] = useState<{ open: boolean; task: ScheduleTask | null }>({
        open: false,
        task: null,
    })
    const [confirm, setConfirm] = useState<{ type: 'schedule' | 'task'; task?: ScheduleTask } | null>(null)
    const [busy, setBusy] = useState(false)

    if (!data) {
        return (
            <ServerContentBlock title='Schedule'>
                <Spinner />
            </ServerContentBlock>
        )
    }

    if (!schedule) {
        return (
            <ServerContentBlock title='Schedule'>
                <p className='text-sm text-center text-accent-500 py-6'>This schedule could not be found.</p>
                <div className='flex justify-center'>
                    <Link to={`/servers/${server.id}/schedules`}>
                        <Button as='span'>Back to schedules</Button>
                    </Link>
                </div>
            </ServerContentBlock>
        )
    }

    const run = async () => {
        setBusy(true)
        try {
            await runSchedule(server.uuid, schedule.id)
            notify({ message: 'Schedule started. Results appear here when it finishes.', color: 'green' })
            setTimeout(() => mutate(), 3000)
        } catch (e) {
            notify({ message: httpErrorToHuman(e), color: 'red' })
        } finally {
            setBusy(false)
        }
    }

    const doDelete = async () => {
        if (!confirm) return
        setBusy(true)
        try {
            if (confirm.type === 'schedule') {
                await deleteSchedule(server.uuid, schedule.id)
                notify({ message: 'Schedule deleted', color: 'green' })
                await mutate()
                navigate(`/servers/${server.id}/schedules`)
            } else if (confirm.task) {
                await deleteTask(server.uuid, schedule.id, confirm.task.id)
                notify({ message: 'Task deleted', color: 'green' })
                mutate()
            }
            setConfirm(null)
        } catch (e) {
            notify({ message: httpErrorToHuman(e), color: 'red' })
        } finally {
            setBusy(false)
        }
    }

    return (
        <ServerContentBlock title={`Schedule: ${schedule.name}`}>
            <Link
                to={`/servers/${server.id}/schedules`}
                className='inline-flex items-center gap-1.5 text-xs text-accent-500 hover:text-foreground mb-4'
            >
                <ArrowLeftIcon className='w-3.5 h-3.5' />
                All schedules
            </Link>

            <Card overridePadding className='overflow-hidden'>
                <div className='p-5 flex flex-col md:flex-row md:items-start justify-between gap-4'>
                    <div>
                        <div className='flex items-center gap-3'>
                            <h1 className='text-xl font-semibold text-foreground'>{schedule.name}</h1>
                            <StatusPill s={schedule} />
                        </div>
                        <p className='text-xs text-accent-500 mt-1.5'>
                            Last run at: <span className='text-foreground'>{formatDate(schedule.last_run_at)}</span>
                            <span className='mx-2'>·</span>
                            Next run at:{' '}
                            <span className='text-foreground'>
                                {schedule.is_active ? formatDate(schedule.next_run_at) : 'n/a'}
                            </span>
                        </p>
                        <p className='text-xs text-accent-500 mt-0.5'>
                            Timezone: {schedule.timezone.replace(/_/g, ' ')}
                            {schedule.only_when_online && ' · Only runs when the server is online'}
                        </p>
                    </div>
                    <CronRow cron={schedule.cron} className='md:w-[26rem] shrink-0' />
                </div>

                {schedule.last_status && (
                    <div
                        className={`px-5 py-2.5 border-t border-accent-200 text-xs ${
                            schedule.last_status === 'failed' ? 'text-error' : 'text-accent-500'
                        }`}
                    >
                        Last result: <span className='font-medium capitalize'>{schedule.last_status}</span>
                        {schedule.last_message ? `: ${schedule.last_message}` : ''}
                    </div>
                )}

                <div className='border-t border-accent-200 bg-accent-100/50'>
                    {schedule.tasks.length === 0 ? (
                        <p className='text-sm text-center text-accent-500 py-8'>
                            No tasks have been configured for this schedule.
                        </p>
                    ) : (
                        schedule.tasks.map(task => {
                            const Icon = taskIcon(task.action)
                            return (
                                <div
                                    key={task.id}
                                    className='flex flex-col sm:flex-row sm:items-center gap-3 px-5 py-4 border-b border-accent-200 last:border-0'
                                >
                                    <div className='flex items-center gap-3 flex-1 min-w-0'>
                                        <span className='text-xs font-mono text-accent-400 w-5'>
                                            {task.sequence_id}
                                        </span>
                                        <Icon className='w-5 h-5 text-accent-500 shrink-0' />
                                        <div className='min-w-0'>
                                            <p className='text-sm font-medium text-foreground'>{task.action_label}</p>
                                            {task.action === 'backup' && task.options && (
                                                <p className='text-xs text-accent-500'>
                                                    {[
                                                        task.options.keep_last && `Keep last ${task.options.keep_last}`,
                                                        task.options.delete_after_days &&
                                                            `delete after ${task.options.delete_after_days} days`,
                                                        task.options.mode,
                                                        task.options.compression,
                                                    ]
                                                        .filter(Boolean)
                                                        .join(' · ') || 'No automatic deletion'}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    <div className='flex flex-wrap items-center gap-2'>
                                        {task.continue_on_failure && (
                                            <span className='px-2 py-0.5 rounded text-[11px] bg-amber-500/15 text-amber-600 dark:text-amber-400'>
                                                Continues on failure
                                            </span>
                                        )}
                                        {task.sequence_id > 1 || task.time_offset > 0 ? (
                                            <span className='px-2 py-0.5 rounded text-[11px] bg-accent-200 text-accent-500'>
                                                {task.time_offset > 0
                                                    ? `${offsetText(task.time_offset)} later`
                                                    : 'Immediately after previous'}
                                            </span>
                                        ) : null}
                                        {canManage && (
                                            <>
                                                <Button
                                                    size='sm'
                                                    onClick={() => setTaskModal({ open: true, task })}
                                                    title='Edit task'
                                                >
                                                    <PencilSquareIcon className='w-4 h-4' />
                                                </Button>
                                                <Button
                                                    size='sm'
                                                    color='danger'
                                                    onClick={() => setConfirm({ type: 'task', task })}
                                                    title='Delete task'
                                                >
                                                    <TrashIcon className='w-4 h-4' />
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                </div>
                            )
                        })
                    )}
                </div>
            </Card>

            {canManage && (
                <div className='flex flex-wrap justify-end gap-2 mt-6'>
                    <Button color='danger' onClick={() => setConfirm({ type: 'schedule' })}>
                        Delete
                    </Button>
                    <Button onClick={() => setEditing(true)}>Edit</Button>
                    <Button
                        onClick={() => setTaskModal({ open: true, task: null })}
                        disabled={schedule.tasks.length >= data.meta.max_tasks}
                    >
                        New task
                    </Button>
                    <Button
                        variant='filled'
                        color='success'
                        loading={busy && !confirm}
                        disabled={schedule.tasks.length === 0 || schedule.is_processing}
                        onClick={run}
                    >
                        Run now
                    </Button>
                </div>
            )}

            <ScheduleFormModal
                uuid={server.uuid}
                opened={editing}
                schedule={schedule}
                onClose={() => setEditing(false)}
                onSaved={() => {
                    setEditing(false)
                    notify({ message: 'Schedule updated', color: 'green' })
                    mutate()
                }}
            />

            <TaskFormModal
                uuid={server.uuid}
                scheduleId={schedule.id}
                opened={taskModal.open}
                task={taskModal.task}
                backupLimit={data.meta.backup_limit}
                onClose={() => setTaskModal({ open: false, task: null })}
                onSaved={() => {
                    setTaskModal({ open: false, task: null })
                    notify({ message: 'Task saved', color: 'green' })
                    mutate()
                }}
            />

            <Modal
                opened={Boolean(confirm)}
                onClose={() => setConfirm(null)}
                title={confirm?.type === 'schedule' ? 'Delete schedule' : 'Delete task'}
                size='sm'
            >
                <p className='text-sm text-accent-500'>
                    {confirm?.type === 'schedule'
                        ? 'All tasks will be removed and any running processes will be terminated. Backups it already created are kept.'
                        : 'Are you sure you want to delete this task?'}
                </p>
                <div className='flex justify-end gap-2 mt-5'>
                    <Button size='sm' onClick={() => setConfirm(null)}>
                        Cancel
                    </Button>
                    <Button size='sm' variant='filled' color='danger' loading={busy} onClick={doDelete}>
                        Delete
                    </Button>
                </div>
            </Modal>
        </ServerContentBlock>
    )
}

export default ScheduleEditContainer
