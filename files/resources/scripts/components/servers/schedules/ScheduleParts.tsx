import { Modal, NumberInput } from '@mantine/core'
import { useEffect, useState } from 'react'

import { httpErrorToHuman } from '@/api/http'
import {
    Schedule,
    ScheduleCron,
    SchedulePayload,
    ScheduleTask,
    TaskAction,
    TaskPayload,
    createSchedule,
    createTask,
    scheduleToPayload,
    updateSchedule,
    updateTask,
} from '@/api/server/schedules'

import Button from '@/components/elements/Button'
import Checkbox from '@/components/elements/inputs/Checkbox'
import Select from '@/components/elements/inputs/Select'
import Switch from '@/components/elements/inputs/Switch'
import TextInput from '@/components/elements/inputs/TextInput'

export const CRON_FIELDS: { key: keyof ScheduleCron; label: string }[] = [
    { key: 'minute', label: 'Minute' },
    { key: 'hour', label: 'Hour' },
    { key: 'day_of_month', label: 'Day (Month)' },
    { key: 'month', label: 'Month' },
    { key: 'day_of_week', label: 'Day (Week)' },
]

export const TASK_ACTIONS: { value: TaskAction; label: string }[] = [
    { value: 'backup', label: 'Create backup' },
    { value: 'restart', label: 'Power: Restart server' },
    { value: 'start', label: 'Power: Start server' },
    { value: 'shutdown', label: 'Power: Shut down server' },
    { value: 'stop', label: 'Power: Force stop (kill)' },
]

export const formatDate = (iso: string | null) =>
    iso
        ? new Date(iso).toLocaleString(undefined, {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
          })
        : 'n/a'

export const StatusPill = ({ s }: { s: Pick<Schedule, 'is_active' | 'is_processing'> }) => {
    const cls = s.is_processing
        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
        : s.is_active
          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
          : 'bg-accent-200 text-accent-500'
    return (
        <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${cls}`}>
            {s.is_processing ? 'Processing' : s.is_active ? 'Active' : 'Inactive'}
        </span>
    )
}

/** Five cron columns, Pterodactyl style. */
export const CronRow = ({ cron, className = '' }: { cron: ScheduleCron; className?: string }) => (
    <div className={`grid grid-cols-5 gap-4 text-center ${className}`}>
        {CRON_FIELDS.map(f => (
            <div key={f.key}>
                <p className='font-mono text-sm text-foreground'>{cron[f.key]}</p>
                <p className='text-[11px] uppercase tracking-wide text-accent-500 mt-0.5'>{f.label}</p>
            </div>
        ))}
    </div>
)

const CHEATSHEET: [string, string][] = [
    ['*/5 * * * *', 'Every 5 minutes (minimum allowed is 15)'],
    ['*/15 * * * *', 'Every 15 minutes'],
    ['0 * * * *', 'Every hour'],
    ['0 */6 * * *', 'Every 6 hours'],
    ['0 3 * * *', 'Every day at 03:00'],
    ['30 4 * * 0', 'Every Sunday at 04:30'],
    ['0 2 * * 1-5', 'Weekdays at 02:00'],
    ['0 0 1 * *', 'First day of every month at 00:00'],
]

const browserTimezone = () => {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    } catch {
        return 'UTC'
    }
}

const timezoneOptions = (() => {
    let zones: string[] = []
    try {
        zones = (Intl as any).supportedValuesOf?.('timeZone') ?? []
    } catch {}
    if (!zones.length) zones = ['UTC', 'Europe/London', 'America/New_York', 'Asia/Tokyo']
    if (!zones.includes('UTC')) zones = ['UTC', ...zones]
    return zones.map(z => ({ value: z, label: z.replace(/_/g, ' ') }))
})()

const emptySchedule = (): SchedulePayload => ({
    name: '',
    minute: '0',
    hour: '*/6',
    day_of_month: '*',
    month: '*',
    day_of_week: '*',
    timezone: browserTimezone(),
    is_active: true,
    only_when_online: false,
})

export const ScheduleFormModal = ({
    uuid,
    opened,
    schedule,
    onClose,
    onSaved,
}: {
    uuid: string
    opened: boolean
    schedule?: Schedule | null
    onClose: () => void
    onSaved: (s: Schedule) => void
}) => {
    const [form, setForm] = useState<SchedulePayload>(emptySchedule())
    const [cheatsheet, setCheatsheet] = useState(false)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        if (opened) {
            setForm(schedule ? scheduleToPayload(schedule) : emptySchedule())
            setError(null)
        }
    }, [opened, schedule])

    const set = <K extends keyof SchedulePayload>(k: K, v: SchedulePayload[K]) => setForm(f => ({ ...f, [k]: v }))

    const save = async () => {
        setSaving(true)
        setError(null)
        try {
            const saved = schedule
                ? await updateSchedule(uuid, schedule.id, form)
                : await createSchedule(uuid, form)
            onSaved(saved)
        } catch (e) {
            setError(httpErrorToHuman(e))
        } finally {
            setSaving(false)
        }
    }

    return (
        <Modal opened={opened} onClose={onClose} title={schedule ? 'Edit schedule' : 'Create new schedule'} size='lg'>
            <div className='space-y-4'>
                <TextInput
                    label='Schedule name'
                    description='A human readable identifier for this schedule.'
                    placeholder='Nightly backup'
                    value={form.name}
                    maxLength={64}
                    onChange={e => set('name', e.currentTarget.value)}
                />

                <div>
                    <div className='grid grid-cols-5 gap-2'>
                        {CRON_FIELDS.map(f => (
                            <TextInput
                                key={f.key}
                                label={f.label}
                                value={form[f.key]}
                                className='font-mono'
                                onChange={e => set(f.key, e.currentTarget.value.replace(/\s/g, ''))}
                            />
                        ))}
                    </div>
                    <p className='text-xs text-accent-500 mt-2'>
                        The schedule system supports Cronjob syntax when defining when tasks should begin running.
                        Use the fields above to specify when these tasks should begin running.
                    </p>
                </div>

                <div className='rounded border border-accent-200'>
                    <button
                        type='button'
                        onClick={() => setCheatsheet(v => !v)}
                        className='w-full flex items-center justify-between px-3 py-2 text-xs text-accent-500 hover:text-foreground'
                    >
                        <span>{cheatsheet ? 'Hide cheatsheet' : 'Show cheatsheet'}</span>
                        <span>{cheatsheet ? '−' : '+'}</span>
                    </button>
                    {cheatsheet && (
                        <div className='border-t border-accent-200 px-3 py-2'>
                            <table className='w-full text-xs'>
                                <tbody>
                                    {CHEATSHEET.map(([expr, text]) => (
                                        <tr
                                            key={expr}
                                            className='cursor-pointer hover:bg-accent-100'
                                            onClick={() => {
                                                const [minute, hour, day_of_month, month, day_of_week] = expr.split(' ')
                                                setForm(f => ({ ...f, minute, hour, day_of_month, month, day_of_week }))
                                            }}
                                        >
                                            <td className='py-1 pr-4 font-mono text-foreground whitespace-nowrap'>{expr}</td>
                                            <td className='py-1 text-accent-500'>{text}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            <p className='text-[11px] text-accent-400 mt-2'>
                                Click a row to use it. Fields: minute (0-59), hour (0-23), day of month (1-31), month
                                (1-12), day of week (0-6, Sunday = 0).
                            </p>
                        </div>
                    )}
                </div>

                <Select
                    label='Timezone'
                    searchable
                    value={form.timezone}
                    onChange={v => v && set('timezone', v)}
                    data={timezoneOptions}
                />

                <div className='space-y-3'>
                    <div className='flex items-start justify-between gap-4 rounded border border-accent-200 p-3'>
                        <div>
                            <p className='text-sm text-foreground font-medium'>Only when server is online</p>
                            <p className='text-xs text-accent-500'>
                                Only run this schedule when the server is running.
                            </p>
                        </div>
                        <Switch
                            checked={form.only_when_online}
                            onChange={e => set('only_when_online', e.currentTarget.checked)}
                        />
                    </div>
                    <div className='flex items-start justify-between gap-4 rounded border border-accent-200 p-3'>
                        <div>
                            <p className='text-sm text-foreground font-medium'>Schedule enabled</p>
                            <p className='text-xs text-accent-500'>
                                This schedule will be executed automatically if enabled.
                            </p>
                        </div>
                        <Switch checked={form.is_active} onChange={e => set('is_active', e.currentTarget.checked)} />
                    </div>
                </div>

                {error && <p className='text-xs text-error'>{error}</p>}

                <div className='flex justify-end gap-2 pt-1'>
                    <Button size='sm' onClick={onClose}>
                        Cancel
                    </Button>
                    <Button size='sm' variant='filled' loading={saving} disabled={!form.name.trim()} onClick={save}>
                        {schedule ? 'Save changes' : 'Create schedule'}
                    </Button>
                </div>
            </div>
        </Modal>
    )
}

const emptyTask = (): TaskPayload => ({
    action: 'backup',
    time_offset: 0,
    continue_on_failure: false,
    options: { mode: 'snapshot', compression: 'zstd', keep_last: 7, delete_after_days: null },
})

export const TaskFormModal = ({
    uuid,
    scheduleId,
    opened,
    task,
    backupLimit,
    onClose,
    onSaved,
}: {
    uuid: string
    scheduleId: number
    opened: boolean
    task?: ScheduleTask | null
    backupLimit: number | null | undefined
    onClose: () => void
    onSaved: () => void
}) => {
    const [form, setForm] = useState<TaskPayload>(emptyTask())
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        if (opened) {
            setForm(
                task
                    ? {
                          action: task.action,
                          time_offset: task.time_offset,
                          continue_on_failure: task.continue_on_failure,
                          options: task.options ?? emptyTask().options,
                      }
                    : emptyTask()
            )
            setError(null)
        }
    }, [opened, task])

    const setOpt = (k: string, v: any) => setForm(f => ({ ...f, options: { ...(f.options ?? {}), [k]: v } }))

    const save = async () => {
        setSaving(true)
        setError(null)
        const payload = { ...form, options: form.action === 'backup' ? form.options : undefined }
        try {
            if (task) await updateTask(uuid, scheduleId, task.id, payload)
            else await createTask(uuid, scheduleId, payload)
            onSaved()
        } catch (e) {
            setError(httpErrorToHuman(e))
        } finally {
            setSaving(false)
        }
    }

    return (
        <Modal opened={opened} onClose={onClose} title={task ? 'Edit task' : 'Create task'} size='lg'>
            <div className='space-y-4'>
                <div className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
                    <Select
                        label='Action'
                        value={form.action}
                        onChange={v => v && setForm(f => ({ ...f, action: v as TaskAction }))}
                        data={TASK_ACTIONS}
                    />
                    <NumberInput
                        label='Time offset (in seconds)'
                        min={0}
                        max={900}
                        value={form.time_offset}
                        onChange={v => setForm(f => ({ ...f, time_offset: Math.max(0, Math.min(900, v ?? 0)) }))}
                    />
                </div>
                <p className='text-xs text-accent-500 -mt-2'>
                    The amount of time to wait after the previous task executes before running this one. If this is
                    the first task on a schedule, it is applied from when the schedule starts.
                </p>

                {form.action === 'backup' && (
                    <div className='rounded border border-accent-200 p-3 space-y-3'>
                        <div>
                            <p className='text-sm font-medium text-foreground'>Automatic deletion</p>
                            <p className='text-xs text-accent-500 mt-0.5'>
                                Only backups created by this schedule are deleted, never manual or locked backups.
                                {backupLimit != null && ` This server can hold ${backupLimit} backup(s).`}
                            </p>
                        </div>
                        <div className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
                            <NumberInput
                                label='Keep last (backups)'
                                placeholder='Unlimited'
                                min={1}
                                max={100}
                                value={form.options?.keep_last ?? undefined}
                                onChange={v => setOpt('keep_last', v ?? null)}
                            />
                            <NumberInput
                                label='Delete older than (days)'
                                placeholder='Never'
                                min={1}
                                max={365}
                                value={form.options?.delete_after_days ?? undefined}
                                onChange={v => setOpt('delete_after_days', v ?? null)}
                            />
                            <Select
                                label='Backup mode'
                                value={form.options?.mode ?? 'snapshot'}
                                onChange={v => setOpt('mode', v)}
                                data={[
                                    { value: 'snapshot', label: 'Snapshot (no downtime)' },
                                    { value: 'suspend', label: 'Suspend (short pause)' },
                                    { value: 'kill', label: 'Stop (most consistent)' },
                                ]}
                            />
                            <Select
                                label='Compression'
                                value={form.options?.compression ?? 'zstd'}
                                onChange={v => setOpt('compression', v)}
                                data={[
                                    { value: 'zstd', label: 'ZSTD (recommended)' },
                                    { value: 'gzip', label: 'GZIP' },
                                    { value: 'lzo', label: 'LZO' },
                                    { value: 'none', label: 'None' },
                                ]}
                            />
                        </div>
                    </div>
                )}

                <Checkbox
                    checked={form.continue_on_failure}
                    onChange={e => setForm(f => ({ ...f, continue_on_failure: e.currentTarget.checked }))}
                    label={
                        <span className='text-sm text-foreground'>
                            Continue on failure
                            <span className='block text-xs text-accent-500'>
                                Future tasks will still run if this task fails.
                            </span>
                        </span>
                    }
                />

                {error && <p className='text-xs text-error'>{error}</p>}

                <div className='flex justify-end gap-2 pt-1'>
                    <Button size='sm' onClick={onClose}>
                        Cancel
                    </Button>
                    <Button size='sm' variant='filled' loading={saving} onClick={save}>
                        {task ? 'Save changes' : 'Create task'}
                    </Button>
                </div>
            </div>
        </Modal>
    )
}
