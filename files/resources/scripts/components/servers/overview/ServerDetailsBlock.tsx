import { ServerContext } from '@/state/server'
import { useChartTickLabel } from '@/util/chart'
import { Sizes, convertTimeToSmallest, formatBytes } from '@/util/helpers'
import useNotify from '@/util/useNotify'
import styled from '@emotion/styled'
import { Badge, RingProgress, Skeleton } from '@mantine/core'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Line } from 'react-chartjs-2'
import { useTranslation } from 'react-i18next'
import tw from 'twin.macro'

import getDiskUsage, { DiskUsageData } from '@/api/server/getDiskUsage'

import Card from '@/components/elements/Card'

export const StatRow = styled.div`
    ${tw`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 border border-accent-200 shadow-light dark:shadow-none rounded bg-background`}
    & > div {
        ${tw`border-accent-200 p-6`}
    }

    & > div > p {
        ${tw`font-semibold text-sm text-accent-500`}
    }

    & > div:not(:last-child) {
        ${tw`md:border-r border-accent-200`}
    }

    & > div:nth-of-type(-n + 2) {
        ${tw`border-b lg:border-b-0`}
    }

    & > div:nth-of-type(2) {
        ${tw`md:border-r-0 lg:border-r`}
    }

    & > div:nth-of-type(3) {
        ${tw`border-b md:border-b-0`}
    }

    & > div > p:nth-of-type(2) {
        ${tw`text-2xl font-semibold mt-1 text-foreground`}
    }
`

const StatBox = styled.div`
    ${tw`border border-accent-200 shadow-light dark:shadow-none rounded bg-background p-6`}
`

const ServerDetailsBlock = () => {
    const { t } = useTranslation('server.overview')
    const { t: tStrings } = useTranslation('strings')
    const uuid = ServerContext.useStoreState(state => state.server.data!.uuid)
    const server = ServerContext.useStoreState(state => state.server.data!)
    const status = ServerContext.useStoreState(state => state.status.data)
    const getStatus = ServerContext.useStoreActions(
        actions => actions.status.getStatus
    )
    const isUpdating = useRef(true)
    const notify = useNotify()

    useEffect(() => {
        isUpdating.current = true

        const update = async () => {
            if (!isUpdating.current) return

            try {
                await getStatus(uuid)
            } catch {
                notify({
                    title: tStrings('error'),
                    message: t('poll_status_error'),
                    color: 'red',
                })

                setTimeout(update, 5000)

                return
            }

            setTimeout(update, 1000)
        }

        update()

        return () => {
            isUpdating.current = false
        }
    }, [])

    const [diskUsage, setDiskUsage] = useState<DiskUsageData | null>(null)

    useEffect(() => {
        let active = true
        let timer: number | undefined

        const load = async () => {
            try {
                const data = await getDiskUsage(uuid)
                if (active) setDiskUsage(data)
            } catch {
                if (active) setDiskUsage({ available: false, used: null, total: null })
            }
            if (active) timer = window.setTimeout(load, 30000)
        }

        load()

        return () => {
            active = false
            if (timer) window.clearTimeout(timer)
        }
    }, [uuid])

    const memory = {
        used: formatBytes(status?.memoryUsed || 0),
        total: formatBytes(server.limits.memory),
    }

    const disk = formatBytes(server.limits.disk, 0)
    const diskAvailable =
        !!diskUsage?.available && !!diskUsage.total && diskUsage.used !== null
    const diskUsed = diskAvailable ? formatBytes(diskUsage!.used!) : null
    const diskTotal = diskAvailable ? formatBytes(diskUsage!.total!) : null
    const diskPercent = diskAvailable
        ? Math.min(100, Math.round((diskUsage!.used! / diskUsage!.total!) * 100))
        : 0
    const uptime = convertTimeToSmallest(status?.uptime || 0)

    const bandwidth = useMemo(() => {
        const total = server.limits.bandwidth
            ? formatBytes(server.limits.bandwidth)
            : undefined
        const percentage = server.limits.bandwidth
            ? Math.floor(
                  (server.usages.bandwidth / server.limits.bandwidth) * 10000
              ) / 100
            : 0
        const used = formatBytes(
            server.usages.bandwidth,
            undefined,
            total?.unit ? total.unit : undefined
        )

        return { used, total, percentage }
    }, [server])

    const cpuGraph = useChartTickLabel('CPU', 100, '%', 2)
    const memoryGraph = useChartTickLabel(
        'Memory',
        memory.total.size,
        memory.total.unit,
        2
    )

    useEffect(() => {
        if (status) {
            cpuGraph.push(Math.floor(status.cpuUsed * 10000) / 100)
            memoryGraph.push(
                formatBytes(status.memoryUsed, 2, memory.total.unit as Sizes)
                    .size
            )
        }
    }, [status])

    const cpuPercent = status
        ? Math.min(100, Math.floor(status.cpuUsed * 100))
        : 0
    const memPercent =
        status && server.limits.memory > 0
            ? Math.min(
                  100,
                  Math.round((status.memoryUsed / server.limits.memory) * 100)
              )
            : 0

    return (
        <>
            {!status ? (
                <Skeleton className='w-full col-span-10 !h-[760px] md:!h-[400px] lg:!h-[260px]' />
            ) : (
                <div className='col-span-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4'>
                    <StatBox>
                        <p className='font-semibold text-sm text-accent-500'>
                            {t('state')}
                        </p>
                        <div className='flex space-x-2 items-center mt-1'>
                            <div
                                className={`w-3 h-3 rounded-full transition-colors ${
                                    status.state === 'running'
                                        ? 'bg-green-500'
                                        : 'bg-red-500'
                                }`}
                            ></div>
                            <p className='text-2xl font-semibold text-foreground'>
                                {t(`states.${status.state}`)}
                            </p>
                        </div>
                    </StatBox>
                    <StatBox>
                        <div className='flex items-center justify-between'>
                            <p className='font-semibold text-sm text-accent-500'>
                                {tStrings('cpu')}
                            </p>
                            <span className='text-xs text-accent-500'>
                                {server.limits.cpu} Cores
                            </span>
                        </div>
                        <p className='text-2xl font-semibold mt-1 text-foreground'>
                            {cpuPercent}%
                        </p>
                        <div className='h-1.5 rounded-full bg-accent-200 overflow-hidden mt-2.5'>
                            <div
                                className='h-full bg-foreground transition-all'
                                style={{ width: `${cpuPercent}%` }}
                            />
                        </div>
                    </StatBox>
                    <StatBox>
                        <div className='flex items-center justify-between'>
                            <p className='font-semibold text-sm text-accent-500'>
                                {tStrings('memory')}
                            </p>
                            <span className='text-xs text-accent-500'>
                                {memPercent}%
                            </span>
                        </div>
                        <div className='flex space-x-2 items-end mt-1'>
                            <p className='text-2xl font-semibold text-foreground'>
                                {memory.used.size} {memory.used.unit}
                            </p>
                            <p className='text-sm font-semibold description mb-[0.3rem]'>
                                / {memory.total.size} {memory.total.unit}
                            </p>
                        </div>
                        <div className='h-1.5 rounded-full bg-accent-200 overflow-hidden mt-2.5'>
                            <div
                                className='h-full bg-accent-500 transition-all'
                                style={{ width: `${memPercent}%` }}
                            />
                        </div>
                    </StatBox>
                    <StatBox>
                        <p className='font-semibold text-sm text-accent-500'>
                            {t('uptime')}
                        </p>
                        <div className='flex space-x-2 items-end mt-1'>
                            <p className='text-2xl font-semibold text-foreground'>
                                {Math.floor(uptime.time)}
                            </p>
                            <p className='text-sm font-semibold description mb-[0.3rem]'>
                                {uptime.unit}
                            </p>
                        </div>
                    </StatBox>
                    <div className='col-span-1 md:col-span-2 lg:col-span-4 grid grid-cols-1 md:grid-cols-3 gap-4'>
                        <StatBox>
                            <p className='font-semibold text-sm text-accent-500'>
                                VM ID
                            </p>
                            <p className='text-2xl font-semibold mt-1 text-foreground font-mono'>
                                {server.vmid}
                            </p>
                        </StatBox>
                        <StatBox>
                            <div className='flex items-center justify-between'>
                                <p className='font-semibold text-sm text-accent-500'>
                                    Disk
                                </p>
                                <span className='text-xs text-accent-500'>
                                    {diskAvailable
                                        ? `${diskPercent}%`
                                        : `${disk.size} ${disk.unit}`}
                                </span>
                            </div>
                            {diskAvailable ? (
                                <>
                                    <div className='flex space-x-2 items-end mt-1'>
                                        <p className='text-2xl font-semibold text-foreground'>
                                            {diskUsed!.size} {diskUsed!.unit}
                                        </p>
                                        <p className='text-sm font-semibold description mb-[0.3rem]'>
                                            / {diskTotal!.size} {diskTotal!.unit}
                                        </p>
                                    </div>
                                    <div className='h-1.5 rounded-full bg-accent-200 overflow-hidden mt-2.5'>
                                        <div
                                            className={`h-full transition-all ${
                                                diskPercent >= 90
                                                    ? 'bg-red-500'
                                                    : diskPercent >= 75
                                                    ? 'bg-yellow-500'
                                                    : 'bg-foreground'
                                            }`}
                                            style={{ width: `${diskPercent}%` }}
                                        />
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className='flex space-x-2 items-end mt-1'>
                                        <p className='text-2xl font-semibold text-foreground'>
                                            {disk.size}
                                        </p>
                                        <p className='text-sm font-semibold description mb-[0.3rem]'>
                                            {disk.unit}
                                        </p>
                                    </div>
                                    <p className='text-xs text-accent-500 mt-2'>
                                        {diskUsage === null
                                            ? 'Loading usage…'
                                            : 'Usage unavailable (guest agent not running)'}
                                    </p>
                                </>
                            )}
                        </StatBox>
                        <StatBox>
                            <p className='font-semibold text-sm text-accent-500'>
                                Backups
                            </p>
                            <div className='flex space-x-2 items-end mt-1'>
                                <p className='text-2xl font-semibold text-foreground'>
                                    {server.limits.backups ?? 'Unlimited'}
                                </p>
                                {server.limits.backups != null && (
                                    <p className='text-sm font-semibold description mb-[0.3rem]'>
                                        {server.limits.backups === 1 ? 'slot' : 'slots'}
                                    </p>
                                )}
                            </div>
                        </StatBox>
                    </div>
                </div>
            )}

            <Card className='flex flex-col justify-between items-center col-span-10 lg:col-span-2'>
                <h5 className='h5'>{tStrings('bandwidth_usage')}</h5>
                <div className='relative grid place-items-center mt-5'>
                    <h4 className='absolute text-3xl font-semibold text-foreground'>
                        {Math.floor(bandwidth.percentage)}%
                    </h4>
                    <RingProgress
                        size={128}
                        thickness={12}
                        roundCaps
                        sections={[
                            {
                                value: Math.min(100, bandwidth.percentage),
                                color:
                                    bandwidth.percentage < 85
                                        ? 'green'
                                        : bandwidth.percentage < 100
                                        ? 'yellow'
                                        : 'red',
                            },
                        ]}
                    />
                </div>
                <Badge
                    className='!normal-case mt-4'
                    size='lg'
                    color='gray'
                    variant='outline'
                >
                    {bandwidth.used.size}{' '}
                    {bandwidth.total ? '' : bandwidth.used.unit} /{' '}
                    {bandwidth.total
                        ? `${bandwidth.total.size} ${bandwidth.total.unit}`
                        : tStrings('unlimited')}
                </Badge>
            </Card>

            <Card className='flex flex-col space-y-5 col-span-10 md:col-span-5 lg:col-span-4'>
                <div className='flex items-center justify-between'>
                    <h5 className='h5'>{tStrings('cpu')}</h5>
                    <span className='text-xs font-medium text-accent-500'>
                        {cpuPercent}% live
                    </span>
                </div>
                <Line {...cpuGraph.props} />
            </Card>
            <Card className='flex flex-col space-y-5 col-span-10 md:col-span-5 lg:col-span-4'>
                <div className='flex items-center justify-between'>
                    <h5 className='h5'>{tStrings('memory')}</h5>
                    <span className='text-xs font-medium text-accent-500'>
                        {memory.used.size} {memory.used.unit}
                    </span>
                </div>
                <Line {...memoryGraph.props} />
            </Card>
        </>
    )
}

export default ServerDetailsBlock
