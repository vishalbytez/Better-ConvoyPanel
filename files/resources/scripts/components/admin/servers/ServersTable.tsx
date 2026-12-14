import { formatBytes } from '@/util/helpers'
import useNotify from '@/util/useNotify'
import usePagination from '@/util/usePagination'
import { Badge } from '@mantine/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import {
    BulkServerAction,
    bulkServerAction,
} from '@/api/admin/servers/adminServerActions'
import suspendServer from '@/api/admin/servers/suspendServer'
import unsuspendServer from '@/api/admin/servers/unsuspendServer'
import useServersSWR from '@/api/admin/servers/useServersSWR'
import { impersonateUser } from '@/api/admin/users/impersonateUser'
import { ServerBuild } from '@/api/server/getServer'

import RetryProvisionModal from '@/components/admin/servers/RetryProvisionModal'
import Button from '@/components/elements/Button'
import Menu from '@/components/elements/Menu'
import Pagination from '@/components/elements/Pagination'
import Spinner from '@/components/elements/Spinner'
import Table, {
    Actions,
    ColumnArray,
    RowActionsProps,
} from '@/components/elements/displays/Table'

interface Props {
    query?: string
    className?: string
    nodeId?: number
    userId?: number
}

const ServersTable = ({ query, className, nodeId, userId }: Props) => {
    const { t: tStrings } = useTranslation('strings')
    const [page, setPage] = usePagination()
    const navigate = useNavigate()
    const notify = useNotify()
    const [retryTarget, setRetryTarget] = useState<{ id: string; name: string } | null>(null)
    const [bulkLoading, setBulkLoading] = useState<BulkServerAction | null>(
        null
    )

    const { data, mutate } = useServersSWR({
        page,
        query,
        nodeId,
        userId,
        include: ['node', 'user'],
    })

    const handleBulk = async (
        selectedIndices: Record<number, boolean>,
        items: ServerBuild[],
        action: BulkServerAction
    ) => {
        const ids = Object.entries(selectedIndices)
            .filter(([, checked]) => checked)
            .map(([idx]) => items[Number(idx)]?.id)
            .filter(Boolean) as string[]

        if (ids.length === 0) return
        setBulkLoading(action)
        try {
            const res = await bulkServerAction(ids, action)
            notify({
                message: `Bulk ${action}: ${res.succeeded.length} succeeded${
                    res.failed.length ? `, ${res.failed.length} failed` : ''
                }.`,
                color: res.failed.length ? 'yellow' : 'green',
            })
            mutate()
        } catch {
            notify({ message: `Bulk ${action} failed.`, color: 'red' })
        } finally {
            setBulkLoading(null)
        }
    }

    const columns: ColumnArray<ServerBuild> = [
        {
            accessor: 'name',
            header: tStrings('name'),
            cell: ({ value, row }) => (
                <div>
                    <Link
                        to={`/admin/servers/${row.id}`}
                        className='link text-foreground font-medium'
                    >
                        {value}
                    </Link>
                    <p className='text-xs text-accent-500 font-mono'>
                        {row.hostname}
                    </p>
                </div>
            ),
        },
        {
            accessor: 'status',
            header: 'Status',
            cell: ({ value }) => {
                if (!value) {
                    return (
                        <Badge color='green' size='xs' radius='sm'>
                            Active
                        </Badge>
                    )
                }
                return (
                    <Badge
                        color={
                            value === 'suspended'
                                ? 'orange'
                                : value.includes('failed')
                                  ? 'red'
                                  : 'blue'
                        }
                        size='xs'
                        radius='sm'
                    >
                        {value.replace('_', ' ')}
                    </Badge>
                )
            },
        },
        {
            accessor: 'limits',
            header: 'Specs / IP',
            cell: ({ value }) => {
                const mem = formatBytes(value.memory, 0)
                const disk = formatBytes(value.disk, 0)
                const ip =
                    value.addresses.ipv4[0]?.address ||
                    value.addresses.ipv6[0]?.address
                return (
                    <div className='text-xs'>
                        <p className='text-foreground font-medium'>
                            {value.cpu}C · {mem.size}
                            {mem.unit} · {disk.size}
                            {disk.unit}
                        </p>
                        {ip && (
                            <p className='text-accent-500 font-mono'>{ip}</p>
                        )}
                    </div>
                )
            },
        },
        {
            accessor: 'user',
            header: tStrings('owner'),
            cell: ({ value }) => (
                <Link
                    to={`/admin/users/${value!.id}/settings`}
                    className='link text-foreground'
                >
                    {value!.email}
                </Link>
            ),
        },
        {
            accessor: 'node',
            header: tStrings('node'),
            cell: ({ value }) => (
                <Link
                    to={`/admin/nodes/${value!.id}`}
                    className='link text-foreground'
                >
                    {value!.name}
                </Link>
            ),
        },
    ]

    const rowActions = ({ row: server }: RowActionsProps<ServerBuild>) => {
        return (
            <Actions>
                <Menu.Item onClick={() => navigate(`/admin/servers/${server.id}`)}>
                    Configure Server
                </Menu.Item>
                <Menu.Item onClick={() => setRetryTarget({ id: server.id, name: server.name })}>
                    Retry / Re-Provision VM
                </Menu.Item>
                <Menu.Item onClick={() => navigate(`/servers/${server.id}`)}>
                    View as Client
                </Menu.Item>
                {server.user && (
                    <Menu.Item
                        onClick={() =>
                            impersonateUser(
                                server.user!.id,
                                `/servers/${server.id}`
                            )
                        }
                    >
                        View as Owner
                    </Menu.Item>
                )}
                <Menu.Divider />
                {server.status === 'suspended' ? (
                    <Menu.Item
                        color='green'
                        onClick={() =>
                            unsuspendServer(server.id).then(() => {
                                notify({
                                    message: `${server.name} unsuspended.`,
                                    color: 'green',
                                })
                                mutate()
                            })
                        }
                    >
                        Unsuspend
                    </Menu.Item>
                ) : (
                    <Menu.Item
                        color='orange'
                        onClick={() =>
                            suspendServer(server.id).then(() => {
                                notify({
                                    message: `${server.name} suspended.`,
                                    color: 'green',
                                })
                                mutate()
                            })
                        }
                    >
                        Suspend
                    </Menu.Item>
                )}
                <Menu.Item
                    onClick={() => {
                        navigator.clipboard.writeText(server.uuid)
                        notify({ message: 'Copied UUID.', color: 'green' })
                    }}
                >
                    Copy UUID
                </Menu.Item>
            </Actions>
        )
    }

    return (
        <div className={className}>
            <RetryProvisionModal
                open={Boolean(retryTarget)}
                onClose={() => setRetryTarget(null)}
                serverId={retryTarget?.id ?? null}
                serverName={retryTarget?.name}
                onSuccess={() => mutate()}
            />
            {!data ? (
                <Spinner />
            ) : (
                <Pagination data={data} onPageSelect={setPage}>
                    {({ items }) => (
                        <Table
                            selectable
                            columns={columns}
                            data={items}
                            rowActions={rowActions}
                            headerActions={({ rows }) => {
                                const count =
                                    Object.values(rows).filter(Boolean).length
                                if (count === 0) return null
                                return (
                                    <div className='flex flex-wrap items-center gap-1.5'>
                                        <span className='text-xs font-medium text-foreground mr-1'>
                                            {count} selected:
                                        </span>
                                        {(
                                            [
                                                'start',
                                                'restart',
                                                'shutdown',
                                                'suspend',
                                                'unsuspend',
                                            ] as BulkServerAction[]
                                        ).map(act => (
                                            <Button
                                                key={act}
                                                size='sm'
                                                loading={bulkLoading === act}
                                                disabled={Boolean(bulkLoading)}
                                                onClick={() =>
                                                    handleBulk(rows, items, act)
                                                }
                                            >
                                                <span className='capitalize'>
                                                    {act}
                                                </span>
                                            </Button>
                                        ))}
                                    </div>
                                )
                            }}
                        />
                    )}
                </Pagination>
            )}
        </div>
    )
}

export default ServersTable
