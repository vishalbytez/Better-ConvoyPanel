import { ServerContext } from '@/state/server'
import useNotify from '@/util/useNotify'
import { CheckIcon, ClipboardDocumentIcon } from '@heroicons/react/24/outline'
import { Badge } from '@mantine/core'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import Card from '@/components/elements/Card'
import Display from '@/components/elements/displays/DisplayRow'

import { Dd, Dt } from '@/components/dashboard/ServerCard'

const CopyValue = ({ value, label }: { value: string; label?: string }) => {
    const [copied, setCopied] = useState(false)
    const notify = useNotify()

    const copy = () => {
        navigator.clipboard?.writeText(value).then(() => {
            setCopied(true)
            notify({
                message: `Copied ${label || value}`,
                color: 'green',
            })
            setTimeout(() => setCopied(false), 1600)
        })
    }

    return (
        <button
            type='button'
            onClick={copy}
            title={`Copy ${value}`}
            className='inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-foreground transition-colors bg-transparent cursor-pointer text-left max-w-full'
        >
            <span className='truncate font-mono'>{value}</span>
            {copied ? (
                <CheckIcon className='w-3.5 h-3.5 text-green-500 shrink-0' />
            ) : (
                <ClipboardDocumentIcon className='w-3.5 h-3.5 text-accent-400 shrink-0' />
            )}
        </button>
    )
}

const ServerNetworkBlock = () => {
    const server = ServerContext.useStoreState(state => state.server.data!)
    const { t } = useTranslation('server.settings')
    const { t: tStrings } = useTranslation('strings')

    const addresses = useMemo(
        () => [
            ...server.limits.addresses.ipv4,
            ...server.limits.addresses.ipv6,
        ],
        [server.limits.addresses]
    )

    return (
        <Card className='flex flex-col col-span-10 relative'>
            <div className='flex items-center justify-between'>
                <h5 className='h5'>{tStrings('network')}</h5>
                <span className='text-xs text-accent-500'>
                    {addresses.length}{' '}
                    {addresses.length === 1 ? 'allocation' : 'allocations'}
                </span>
            </div>
            <div className='flex flex-col space-y-3 mt-3'>
                <dl>
                    <Dt>{tStrings('ip')}</Dt>
                    {addresses.length === 0 ? (
                        <Dd>{t('ip_allocation.empty_state')}</Dd>
                    ) : (
                        <Display.Group className='mt-3'>
                            {addresses.map(ip => (
                                <Display.Row
                                    key={ip.id}
                                    className='grid-cols-1 md:grid-cols-4 gap-3 text-sm items-center'
                                >
                                    <div className='flex items-center gap-2'>
                                        <Badge
                                            size='sm'
                                            radius='sm'
                                            color={
                                                ip.type === 'ipv4'
                                                    ? 'blue'
                                                    : 'grape'
                                            }
                                        >
                                            {ip.type.toUpperCase()}
                                        </Badge>
                                        <CopyValue
                                            value={ip.address}
                                            label={`${ip.type.toUpperCase()} address`}
                                        />
                                    </div>
                                    <div className='overflow-hidden'>
                                        <p className='description-small !text-xs'>
                                            CIDR
                                        </p>
                                        <p className='font-mono font-semibold text-foreground'>
                                            {ip.address}/{ip.cidr}
                                        </p>
                                    </div>
                                    <div>
                                        <p className='description-small !text-xs'>
                                            {tStrings('gateway')}
                                        </p>
                                        <CopyValue
                                            value={ip.gateway}
                                            label='gateway'
                                        />
                                    </div>
                                    <div>
                                        <p className='description-small !text-xs'>
                                            {tStrings('mac_address')}
                                        </p>
                                        {ip.macAddress ? (
                                            <CopyValue
                                                value={ip.macAddress}
                                                label='MAC address'
                                            />
                                        ) : (
                                            <p className='text-foreground font-semibold'>
                                                {tStrings('none')}
                                            </p>
                                        )}
                                    </div>
                                </Display.Row>
                            ))}
                        </Display.Group>
                    )}
                </dl>
            </div>
        </Card>
    )
}

export default ServerNetworkBlock
