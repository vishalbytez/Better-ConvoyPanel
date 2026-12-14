import { MagnifyingGlassIcon } from '@heroicons/react/20/solid'
import { ArrowPathIcon, ShieldCheckIcon } from '@heroicons/react/24/outline'
import { Badge, Modal, Pagination, Select } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useEffect, useState } from 'react'
import useSWR from 'swr'

import { AuditLogItem, getAuditLogs } from '@/api/admin/auditEmail'

import Button from '@/components/elements/Button'
import Card from '@/components/elements/Card'
import PageContentBlock from '@/components/elements/PageContentBlock'
import Spinner from '@/components/elements/Spinner'
import TextInput from '@/components/elements/inputs/TextInput'

export const formatDateTime = (iso: string | null) =>
    iso
        ? new Date(iso).toLocaleString(undefined, {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
          })
        : '—'

const methodColor: Record<string, string> = {
    POST: 'green',
    PUT: 'blue',
    PATCH: 'blue',
    DELETE: 'red',
}

const actorBadge: Record<string, { label: string; color: string }> = {
    admin: { label: 'Admin', color: 'violet' },
    user: { label: 'Customer', color: 'blue' },
    api: { label: 'API', color: 'orange' },
    system: { label: 'System', color: 'gray' },
}

const ActorBadge = ({ type }: { type: string }) => {
    const b = actorBadge[type] ?? actorBadge.system
    return (
        <Badge size='xs' variant='light' color={b.color}>
            {b.label}
        </Badge>
    )
}

const AuditLogsContainer = () => {
    const [page, setPage] = useState(1)
    const [search, setSearch] = useState('')
    const [debouncedSearch] = useDebouncedValue(search, 300)
    const [userId, setUserId] = useState<string | null>(null)
    const [actorType, setActorType] = useState<string | null>(null)
    const [result, setResult] = useState<string | null>(null)
    const [selected, setSelected] = useState<AuditLogItem | null>(null)

    useEffect(() => setPage(1), [debouncedSearch, userId, actorType, result])

    const { data, isValidating, mutate } = useSWR(
        ['admin:audit-logs', page, debouncedSearch, userId, actorType, result],
        () =>
            getAuditLogs({
                page,
                search: debouncedSearch,
                user_id: userId,
                actor_type: actorType,
                result,
            }),
        { refreshInterval: 30000, keepPreviousData: true }
    )

    return (
        <PageContentBlock title='Audit Logs'>
            <Modal
                opened={Boolean(selected)}
                onClose={() => setSelected(null)}
                title='Audit Entry'
                size='lg'
            >
                {selected && (
                    <div className='space-y-4 text-sm'>
                        <p className='text-foreground font-medium'>{selected.description}</p>
                        <div className='grid grid-cols-2 gap-3 text-xs'>
                            <div>
                                <p className='dt'>Performed by</p>
                                <div className='flex items-center gap-1.5 mt-0.5'>
                                    <p className='text-foreground'>{selected.actor_name || 'System'}</p>
                                    <ActorBadge type={selected.actor_type} />
                                </div>
                                <p className='text-accent-500'>{selected.actor_email}</p>
                            </div>
                            <div>
                                <p className='dt'>Time</p>
                                <p className='text-foreground mt-0.5'>
                                    {formatDateTime(selected.created_at)}
                                </p>
                            </div>
                            <div>
                                <p className='dt'>Action</p>
                                <p className='font-mono text-foreground mt-0.5'>{selected.action}</p>
                            </div>
                            <div>
                                <p className='dt'>Result</p>
                                <p className='text-foreground mt-0.5'>
                                    {selected.status_code
                                        ? `${selected.status_code} ${selected.status_code >= 400 ? '(failed)' : '(success)'}`
                                        : '—'}
                                </p>
                            </div>
                            <div>
                                <p className='dt'>IP Address</p>
                                <p className='font-mono text-foreground mt-0.5'>{selected.ip || '—'}</p>
                            </div>
                            <div>
                                <p className='dt'>Target</p>
                                <p className='text-foreground mt-0.5'>
                                    {selected.subject_label
                                        ? `${selected.subject_type}: ${selected.subject_label}`
                                        : '—'}
                                </p>
                            </div>
                        </div>
                        <div>
                            <p className='dt mb-1'>Request</p>
                            <p className='font-mono text-xs text-foreground break-all'>
                                {selected.method} {selected.path}
                            </p>
                        </div>
                        <div>
                            <p className='dt mb-1'>User Agent</p>
                            <p className='text-xs text-accent-500 break-all'>
                                {selected.user_agent || '—'}
                            </p>
                        </div>
                        <div>
                            <p className='dt mb-1'>Details (secrets redacted)</p>
                            <pre className='p-3 rounded bg-accent-100 border border-accent-200 text-xs overflow-auto max-h-64 whitespace-pre-wrap text-foreground'>
                                {JSON.stringify(selected.properties, null, 2)}
                            </pre>
                        </div>
                    </div>
                )}
            </Modal>

            <div className='mb-6 flex flex-wrap items-center justify-between gap-4'>
                <div>
                    <h1 className='text-2xl font-semibold text-foreground'>Audit Logs</h1>
                    <p className='description-small mt-1'>
                        Every action on the panel: customers, administrators, API and system events
                    </p>
                </div>
                <Button size='sm' loading={isValidating} onClick={() => mutate()}>
                    <span className='inline-flex items-center gap-1.5'>
                        <ArrowPathIcon className='w-3.5 h-3.5' />
                        <span>Refresh</span>
                    </span>
                </Button>
            </div>

            <Card className='!p-4 mb-4'>
                <div className='grid grid-cols-1 md:grid-cols-4 gap-3'>
                    <TextInput
                        icon={<MagnifyingGlassIcon className='w-4 h-4' />}
                        placeholder='Search action, admin, target, IP…'
                        value={search}
                        onChange={e => setSearch(e.currentTarget.value)}
                    />
                    <Select
                        placeholder='All users'
                        clearable
                        value={userId}
                        onChange={setUserId}
                        data={(data?.admins ?? []).map(a => ({
                            value: String(a.id),
                            label: `${a.name || a.email} (${a.total})`,
                        }))}
                    />
                    <Select
                        placeholder='All roles'
                        clearable
                        value={actorType}
                        onChange={setActorType}
                        data={[
                            { value: 'user', label: 'Customers' },
                            { value: 'admin', label: 'Admins' },
                            { value: 'api', label: 'API token' },
                            { value: 'system', label: 'System' },
                        ]}
                    />
                    <Select
                        placeholder='All results'
                        clearable
                        value={result}
                        onChange={setResult}
                        data={[
                            { value: 'success', label: 'Successful' },
                            { value: 'failed', label: 'Failed' },
                        ]}
                    />
                </div>
            </Card>

            {!data ? (
                <Spinner />
            ) : data.data.length === 0 ? (
                <Card className='flex flex-col items-center justify-center py-12 text-center'>
                    <ShieldCheckIcon className='w-8 h-8 text-accent-400' />
                    <p className='text-sm text-foreground mt-3 font-medium'>No audit entries yet</p>
                    <p className='text-xs text-accent-500 mt-1'>
                        Actions will appear here as they happen.
                    </p>
                </Card>
            ) : (
                <Card className='!p-0 overflow-hidden'>
                    <div className='overflow-x-auto'>
                        <table className='w-full text-sm'>
                            <thead>
                                <tr className='border-b border-accent-200 text-left text-xs text-accent-500'>
                                    <th className='px-4 py-3 font-medium'>Time</th>
                                    <th className='px-4 py-3 font-medium'>User</th>
                                    <th className='px-4 py-3 font-medium'>Action</th>
                                    <th className='px-4 py-3 font-medium'>IP</th>
                                    <th className='px-4 py-3 font-medium text-right'>Result</th>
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
                                            <div className='flex items-center gap-1.5'>
                                                <p className='text-foreground font-medium'>
                                                    {log.actor_name || 'System'}
                                                </p>
                                                <ActorBadge type={log.actor_type} />
                                            </div>
                                            <p className='text-xs text-accent-500'>
                                                {log.actor_type === 'api'
                                                    ? 'API token'
                                                    : log.actor_email}
                                            </p>
                                        </td>
                                        <td className='px-4 py-3'>
                                            <div className='flex items-center gap-2'>
                                                {log.method && (
                                                    <Badge
                                                        size='xs'
                                                        variant='outline'
                                                        color={methodColor[log.method] || 'gray'}
                                                    >
                                                        {log.method}
                                                    </Badge>
                                                )}
                                                <span className='text-foreground'>
                                                    {log.description}
                                                </span>
                                            </div>
                                        </td>
                                        <td className='px-4 py-3 font-mono text-xs text-accent-500'>
                                            {log.ip || '—'}
                                        </td>
                                        <td className='px-4 py-3 text-right'>
                                            {log.status_code && log.status_code >= 400 ? (
                                                <Badge color='red' size='sm' variant='light'>
                                                    Failed {log.status_code}
                                                </Badge>
                                            ) : (
                                                <Badge color='green' size='sm' variant='light'>
                                                    Success
                                                </Badge>
                                            )}
                                        </td>
                                    </tr>
                                ))}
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
        </PageContentBlock>
    )
}

export default AuditLogsContainer
