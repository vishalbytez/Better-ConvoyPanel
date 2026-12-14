import { useStoreState } from '@/state'
import { formatBytes } from '@/util/helpers'
import { usePersistedState } from '@/util/usePersistedState'
import { MagnifyingGlassIcon } from '@heroicons/react/20/solid'
import {
    Bars3Icon,
    ServerStackIcon,
    Squares2X2Icon,
} from '@heroicons/react/24/outline'
import { Skeleton, Switch } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'
import useSWR from 'swr'

import getServers from '@/api/getServers'

import Card from '@/components/elements/Card'
import Pagination from '@/components/elements/Pagination'
import TextInput from '@/components/elements/inputs/TextInput'

import ServerCard from '@/components/dashboard/ServerCard'

type StatusFilter = 'all' | 'active' | 'suspended'

const ServersContainer = () => {
    const { t } = useTranslation('dashboard.index')
    const { t: tStrings } = useTranslation('strings')
    const { search: location } = useLocation()
    const defaultPage = Number(new URLSearchParams(location).get('page') || '1')
    const [page, setPage] = useState(
        !isNaN(defaultPage) && defaultPage > 0 ? defaultPage : 1
    )
    const [query, setQuery] = useState('')
    const [debouncedQuery] = useDebouncedValue(query, 200)
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')

    const uuid = useStoreState(state => state.user.data!.email)
    const rootAdmin = useStoreState(state => state.user.data!.rootAdmin)
    const [showOnlyAdmin, setShowOnlyAdmin] = usePersistedState(
        `${uuid}:show_all_servers`,
        false
    )
    const [isListView, setIsListView] = usePersistedState(
        `${uuid}:list_view`,
        false
    )

    const { data, mutate } = useSWR(
        [
            '/api/client/servers',
            showOnlyAdmin && rootAdmin,
            page,
            debouncedQuery,
        ],
        () =>
            getServers({
                query: debouncedQuery,
                page,
                type: showOnlyAdmin && rootAdmin ? 'all' : undefined,
                perPage: 51,
            })
    )

    useEffect(() => {
        setPage(1)
    }, [debouncedQuery])

    const summary = useMemo(() => {
        const items = data?.items ?? []
        const totalServers = data?.pagination.total ?? items.length
        const suspended = items.filter(s => s.status === 'suspended').length
        const active = items.length - suspended
        const totalCpu = items.reduce((acc, s) => acc + s.limits.cpu, 0)
        const totalMem = formatBytes(
            items.reduce((acc, s) => acc + s.limits.memory, 0),
            1
        )
        const totalDisk = formatBytes(
            items.reduce((acc, s) => acc + s.limits.disk, 0),
            1
        )

        return { totalServers, active, suspended, totalCpu, totalMem, totalDisk }
    }, [data])

    const filterServers = (items: NonNullable<typeof data>['items']) => {
        if (statusFilter === 'active') {
            return items.filter(s => s.status !== 'suspended')
        }
        if (statusFilter === 'suspended') {
            return items.filter(s => s.status === 'suspended')
        }
        return items
    }

    return (
        <>
                        <div className='grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6'>
                <Card className='!p-4'>
                    <div>
                        <p className='dt'>Total Servers</p>
                        <p className='text-2xl font-semibold text-foreground mt-1.5'>
                            {data ? summary.totalServers : '-'}
                        </p>
                        <p className='text-xs text-accent-500 mt-1'>
                            {data
                                ? `${summary.active} active · ${summary.suspended} suspended`
                                : 'Loading...'}
                        </p>
                    </div>
                </Card>

                <Card className='!p-4'>
                    <div>
                        <p className='dt'>Allocated vCPU</p>
                        <p className='text-2xl font-semibold text-foreground mt-1.5'>
                            {data ? `${summary.totalCpu}` : '-'}
                        </p>
                        <p className='text-xs text-accent-500 mt-1'>
                            Total CPU cores
                        </p>
                    </div>
                </Card>

                <Card className='!p-4'>
                    <div>
                        <p className='dt'>Allocated RAM</p>
                        <p className='text-2xl font-semibold text-foreground mt-1.5'>
                            {data
                                ? `${summary.totalMem.size} ${summary.totalMem.unit}`
                                : '-'}
                        </p>
                        <p className='text-xs text-accent-500 mt-1'>
                            Total memory
                        </p>
                    </div>
                </Card>

                <Card className='!p-4'>
                    <div>
                        <p className='dt'>Allocated Storage</p>
                        <p className='text-2xl font-semibold text-foreground mt-1.5'>
                            {data
                                ? `${summary.totalDisk.size} ${summary.totalDisk.unit}`
                                : '-'}
                        </p>
                        <p className='text-xs text-accent-500 mt-1'>
                            Total NVMe / Disk
                        </p>
                    </div>
                </Card>
            </div>

            {/* Search, Filter & View Controls */}
            <div className='flex flex-col md:flex-row md:items-center gap-3 mb-6'>
                <div className='flex-1'>
                    <TextInput
                        icon={
                            <MagnifyingGlassIcon className='text-accent-400 w-4 h-4' />
                        }
                        value={query}
                        onChange={e => setQuery(e.currentTarget.value)}
                        placeholder={`${tStrings('search')} servers...`}
                    />
                </div>

                <div className='flex flex-wrap items-center gap-2'>
                    <div className='inline-flex rounded border border-accent-200 bg-background p-0.5'>
                        {(['all', 'active', 'suspended'] as StatusFilter[]).map(
                            key => (
                                <button
                                    key={key}
                                    type='button'
                                    onClick={() => setStatusFilter(key)}
                                    className={`px-3 py-1.5 rounded text-xs font-medium capitalize transition-colors cursor-pointer ${
                                        statusFilter === key
                                            ? 'bg-foreground text-background'
                                            : 'text-accent-500 hover:text-foreground bg-transparent'
                                    }`}
                                >
                                    {key}
                                </button>
                            )
                        )}
                    </div>

                    <div className='inline-flex rounded border border-accent-200 bg-background p-0.5'>
                        <button
                            type='button'
                            title='Grid view'
                            onClick={() => setIsListView(false)}
                            className={`p-1.5 rounded transition-colors cursor-pointer ${
                                !isListView
                                    ? 'bg-accent-200 text-foreground'
                                    : 'text-accent-500 hover:text-foreground bg-transparent'
                            }`}
                        >
                            <Squares2X2Icon className='w-4 h-4' />
                        </button>
                        <button
                            type='button'
                            title='List view'
                            onClick={() => setIsListView(true)}
                            className={`p-1.5 rounded transition-colors cursor-pointer ${
                                isListView
                                    ? 'bg-accent-200 text-foreground'
                                    : 'text-accent-500 hover:text-foreground bg-transparent'
                            }`}
                        >
                            <Bars3Icon className='w-4 h-4' />
                        </button>
                    </div>

                    {rootAdmin && (
                        <div className='flex items-center gap-2 px-3 py-1.5 rounded border border-accent-200 bg-background'>
                            <span className='text-xs font-medium text-accent-600'>
                                {t('show_all_servers')}
                            </span>
                            <Switch
                                size='xs'
                                checked={Boolean(showOnlyAdmin)}
                                onChange={() =>
                                    setShowOnlyAdmin(!showOnlyAdmin)
                                }
                            />
                        </div>
                    )}
                </div>
            </div>

            {/* Server List / Grid */}
            <div>
                {!data ? (
                    <div className='grid sm:grid-cols-2 xl:grid-cols-3 gap-5'>
                        {[1, 2, 3, 4, 5, 6].map(val => (
                            <Skeleton key={val} height='190px' radius='md' />
                        ))}
                    </div>
                ) : data.pagination.total === 0 ? (
                    <Card className='text-center py-12'>
                        <ServerStackIcon className='w-10 h-10 mx-auto text-accent-400 mb-3' />
                        <p className='text-sm font-medium text-foreground'>
                            {showOnlyAdmin
                                ? t('no_servers_admin_empty_state')
                                : t('no_servers_empty_state')}
                        </p>
                    </Card>
                ) : (
                    <Pagination data={data} onPageSelect={setPage}>
                        {({ items }) => {
                            const visible = filterServers(items)
                            if (visible.length === 0) {
                                return (
                                    <Card className='text-center py-10'>
                                        <p className='text-sm text-accent-500'>
                                            No servers match the selected filter.
                                        </p>
                                    </Card>
                                )
                            }
                            return (
                                <div
                                    className={
                                        isListView
                                            ? 'flex flex-col gap-3'
                                            : 'grid sm:grid-cols-2 xl:grid-cols-3 gap-5'
                                    }
                                >
                                    {visible.map(server => (
                                        <ServerCard
                                            key={server.uuid}
                                            server={server}
                                            compact={Boolean(isListView)}
                                            onActionComplete={() => mutate()}
                                        />
                                    ))}
                                </div>
                            )
                        }}
                    </Pagination>
                )}
            </div>
        </>
    )
}

export default ServersContainer
