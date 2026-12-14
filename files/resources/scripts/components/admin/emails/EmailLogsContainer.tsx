import { MagnifyingGlassIcon } from '@heroicons/react/20/solid'
import {
    ArrowPathIcon,
    CheckCircleIcon,
    ClockIcon,
    EnvelopeIcon,
    ExclamationTriangleIcon,
} from '@heroicons/react/24/outline'
import { Badge, Modal, Pagination, Select } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import useSWR from 'swr'

import { EmailLogItem, getEmailLog, getEmailLogs } from '@/api/admin/auditEmail'

import { formatDateTime } from '@/components/admin/audit/AuditLogsContainer'
import Button from '@/components/elements/Button'
import Card from '@/components/elements/Card'
import PageContentBlock from '@/components/elements/PageContentBlock'
import Spinner from '@/components/elements/Spinner'
import TextInput from '@/components/elements/inputs/TextInput'

const statusBadge = (status: EmailLogItem['status']) =>
    status === 'sent' ? (
        <Badge color='green' size='sm' variant='light'>Sent</Badge>
    ) : status === 'failed' ? (
        <Badge color='red' size='sm' variant='light'>Failed</Badge>
    ) : (
        <Badge color='yellow' size='sm' variant='light'>Queued</Badge>
    )

const EmailPreviewModal = ({ log, onClose }: { log: EmailLogItem | null; onClose: () => void }) => {
    const { data } = useSWR(log ? ['admin:email-log', log.id] : null, () => getEmailLog(log!.id))

    return (
        <Modal opened={Boolean(log)} onClose={onClose} title={log?.subject} size='xl'>
            {log && (
                <div className='space-y-3'>
                    <div className='grid grid-cols-2 md:grid-cols-4 gap-3 text-xs'>
                        <div>
                            <p className='dt'>To</p>
                            <p className='text-foreground mt-0.5 break-all'>{log.to_email}</p>
                        </div>
                        <div>
                            <p className='dt'>Template</p>
                            <p className='text-foreground mt-0.5'>{log.template_name}</p>
                        </div>
                        <div>
                            <p className='dt'>Status</p>
                            <div className='mt-0.5'>{statusBadge(log.status)}</div>
                        </div>
                        <div>
                            <p className='dt'>{log.sent_at ? 'Sent' : 'Created'}</p>
                            <p className='text-foreground mt-0.5'>
                                {formatDateTime(log.sent_at || log.created_at)}
                            </p>
                        </div>
                    </div>
                    {log.error && (
                        <div className='p-3 rounded border border-red-500/30 bg-red-500/10 text-xs text-red-600 dark:text-red-400 break-all'>
                            <p className='font-semibold mb-1'>
                                Error {log.status === 'queued' ? '(will retry)' : `after ${log.attempts} attempts`}
                            </p>
                            {log.error}
                        </div>
                    )}
                    <p className='text-xs text-accent-500'>
                        Passwords are hidden in this copy. The recipient received the real values.
                    </p>
                    {!data ? (
                        <Spinner />
                    ) : (
                        <iframe
                            title='Email preview'
                            srcDoc={data.html}
                            sandbox=''
                            className='w-full h-[560px] rounded border border-accent-200 bg-white'
                        />
                    )}
                </div>
            )}
        </Modal>
    )
}

const EmailLogsContainer = () => {
    const [page, setPage] = useState(1)
    const [search, setSearch] = useState('')
    const [debouncedSearch] = useDebouncedValue(search, 300)
    const [status, setStatus] = useState<string | null>(null)
    const [template, setTemplate] = useState<string | null>(null)
    const [selected, setSelected] = useState<EmailLogItem | null>(null)

    useEffect(() => setPage(1), [debouncedSearch, status, template])

    const { data, isValidating, mutate } = useSWR(
        ['admin:email-logs', page, debouncedSearch, status, template],
        () => getEmailLogs({ page, search: debouncedSearch, status, template }),
        { refreshInterval: 15000, keepPreviousData: true }
    )

    return (
        <PageContentBlock title='Email Logs'>
            <EmailPreviewModal log={selected} onClose={() => setSelected(null)} />

            <div className='mb-6 flex flex-wrap items-center justify-between gap-4'>
                <div>
                    <h1 className='text-2xl font-semibold text-foreground'>Email Logs</h1>
                    <p className='description-small mt-1'>
                        Every notification email sent to users
                    </p>
                </div>
                <div className='flex items-center gap-2'>
                    <Link to='/admin/email-templates'>
                        <Button size='sm' as='span'>Edit Templates</Button>
                    </Link>
                    <Button size='sm' loading={isValidating} onClick={() => mutate()}>
                        <span className='inline-flex items-center gap-1.5'>
                            <ArrowPathIcon className='w-3.5 h-3.5' />
                            <span>Refresh</span>
                        </span>
                    </Button>
                </div>
            </div>

            {data && (
                <div className='grid grid-cols-1 md:grid-cols-3 gap-4 mb-4'>
                    {[
                        { key: 'sent', label: 'Sent', value: data.summary.sent, icon: CheckCircleIcon, cls: 'text-green-600 border-green-500/30 bg-green-500/10' },
                        { key: 'queued', label: 'Queued / Retrying', value: data.summary.queued, icon: ClockIcon, cls: 'text-yellow-600 border-yellow-500/30 bg-yellow-500/10' },
                        { key: 'failed', label: 'Failed', value: data.summary.failed, icon: ExclamationTriangleIcon, cls: 'text-red-600 border-red-500/30 bg-red-500/10' },
                    ].map(s => (
                        <Card
                            key={s.key}
                            className={`!p-4 flex items-start justify-between cursor-pointer ${status === s.key ? 'ring-1 ring-accent-400' : ''}`}
                            onClick={() => setStatus(status === s.key ? null : s.key)}
                        >
                            <div>
                                <p className='dt'>{s.label}</p>
                                <p className='text-2xl font-semibold text-foreground mt-1.5'>{s.value}</p>
                            </div>
                            <div className={`p-2 rounded border ${s.cls}`}>
                                <s.icon className='w-4 h-4' />
                            </div>
                        </Card>
                    ))}
                </div>
            )}

            {data && data.summary.failed > 0 && (
                <div className='mb-4 p-3 rounded border border-red-500/30 bg-red-500/10 text-xs text-red-600 dark:text-red-400'>
                    Some emails failed to send. Check your SMTP settings in{' '}
                    <Link to='/admin/mail' className='underline font-medium'>Mail / SMTP</Link>.
                </div>
            )}

            <Card className='!p-4 mb-4'>
                <div className='grid grid-cols-1 md:grid-cols-3 gap-3'>
                    <TextInput
                        icon={<MagnifyingGlassIcon className='w-4 h-4' />}
                        placeholder='Search recipient or subject…'
                        value={search}
                        onChange={e => setSearch(e.currentTarget.value)}
                    />
                    <Select
                        placeholder='All templates'
                        clearable
                        value={template}
                        onChange={setTemplate}
                        data={(data?.templates ?? []).map(t => ({ value: t.key, label: t.name }))}
                    />
                    <Select
                        placeholder='All statuses'
                        clearable
                        value={status}
                        onChange={setStatus}
                        data={[
                            { value: 'sent', label: 'Sent' },
                            { value: 'queued', label: 'Queued' },
                            { value: 'failed', label: 'Failed' },
                        ]}
                    />
                </div>
            </Card>

            {!data ? (
                <Spinner />
            ) : data.data.length === 0 ? (
                <Card className='flex flex-col items-center justify-center py-12 text-center'>
                    <EnvelopeIcon className='w-8 h-8 text-accent-400' />
                    <p className='text-sm text-foreground mt-3 font-medium'>No emails yet</p>
                    <p className='text-xs text-accent-500 mt-1'>
                        Emails will appear here as users log in, reinstall servers, and more.
                    </p>
                </Card>
            ) : (
                <Card className='!p-0 overflow-hidden'>
                    <div className='overflow-x-auto'>
                        <table className='w-full text-sm'>
                            <thead>
                                <tr className='border-b border-accent-200 text-left text-xs text-accent-500'>
                                    <th className='px-4 py-3 font-medium'>Time</th>
                                    <th className='px-4 py-3 font-medium'>Recipient</th>
                                    <th className='px-4 py-3 font-medium'>Email</th>
                                    <th className='px-4 py-3 font-medium text-right'>Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.data.map(log => (
                                    <tr
                                        key={log.id}
                                        onClick={() => setSelected(log)}
                                        className='border-b border-accent-200 last:border-0 hover:bg-accent-100 cursor-pointer'
                                    >
                                        <td className='px-4 py-3 whitespace-nowrap text-xs text-accent-500'>
                                            {formatDateTime(log.created_at)}
                                        </td>
                                        <td className='px-4 py-3'>
                                            <p className='text-foreground font-medium'>{log.to_name || '—'}</p>
                                            <p className='text-xs text-accent-500'>{log.to_email}</p>
                                        </td>
                                        <td className='px-4 py-3'>
                                            <p className='text-foreground'>{log.subject}</p>
                                            <p className='text-xs text-accent-500'>{log.template_name}</p>
                                        </td>
                                        <td className='px-4 py-3 text-right'>{statusBadge(log.status)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}

            {data && data.meta.last_page > 1 && (
                <div className='flex items-center justify-between mt-4'>
                    <p className='text-xs text-accent-500'>{data.meta.total} emails</p>
                    <Pagination page={page} onChange={setPage} total={data.meta.last_page} size='sm' />
                </div>
            )}
        </PageContentBlock>
    )
}

export default EmailLogsContainer
