import http, { httpErrorToHuman } from '@/api/http'
import Card from '@/components/elements/Card'
import { ServerContext } from '@/state/server'
import {
    ArrowPathIcon,
    KeyIcon,
    TrashIcon,
} from '@heroicons/react/24/outline'
import { Button, TextInput } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { useCallback, useEffect, useState } from 'react'

export const SSH_KEYS_CHANGED_EVENT = 'server:ssh-keys-changed'

interface InstalledKey {
    type: string
    key: string
    comment: string
    fingerprint: string
    public_key: string
    in_cloud_init: boolean
    in_vm: boolean
}

interface KeysResponse {
    username: string
    live_available: boolean
    keys: InstalledKey[]
}

export default function InstalledSshKeysCard() {
    const uuid = ServerContext.useStoreState(state => state.server.data!.uuid)

    const [username, setUsername] = useState('root')
    const [activeUser, setActiveUser] = useState('root')
    const [data, setData] = useState<KeysResponse | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [removing, setRemoving] = useState<string | null>(null)

    const load = useCallback(
        async (user: string) => {
            setLoading(true)
            setError(null)
            try {
                const { data: res } = await http.get(
                    `/api/client/servers/${uuid}/settings/auth/ssh-keys`,
                    { params: { username: user } }
                )
                setData(res.data)
                setActiveUser(res.data.username)
            } catch (err: any) {
                setError(httpErrorToHuman(err))
            } finally {
                setLoading(false)
            }
        },
        [uuid]
    )

    useEffect(() => {
        load('root')
    }, [load])

    useEffect(() => {
        const handler = () => load(activeUser)
        window.addEventListener(SSH_KEYS_CHANGED_EVENT, handler)
        return () => window.removeEventListener(SSH_KEYS_CHANGED_EVENT, handler)
    }, [load, activeUser])

    const remove = async (key: InstalledKey) => {
        const label = key.comment || key.fingerprint
        if (
            !window.confirm(
                `Remove SSH key "${label}" for user "${activeUser}"?\n\nAnyone using this key will no longer be able to log in.`
            )
        )
            return

        setRemoving(key.key)
        try {
            const { data: res } = await http.delete(
                `/api/client/servers/${uuid}/settings/auth/ssh-keys`,
                { data: { public_key: key.public_key, username: activeUser } }
            )
            showNotification({
                message: res.data?.removed_live
                    ? 'SSH key removed (effective immediately).'
                    : 'SSH key removed from Cloud-Init config.',
                color: 'teal',
            })
            await load(activeUser)
        } catch (err: any) {
            showNotification({
                title: 'Remove failed',
                message: httpErrorToHuman(err),
                color: 'red',
            })
        } finally {
            setRemoving(null)
        }
    }

    const keys = data?.keys ?? []

    return (
        <Card className='space-y-4'>
            <div className='flex flex-col md:flex-row md:items-end justify-between gap-3'>
                <div>
                    <h2 className='text-base font-semibold text-foreground flex items-center gap-2'>
                        <KeyIcon className='w-4 h-4 text-foreground' />
                        Installed SSH Keys
                    </h2>
                    <p className='text-xs text-accent-500 mt-0.5'>
                        Keys that can currently log in to this server
                    </p>
                </div>
                <form
                    className='flex items-end gap-2'
                    onSubmit={e => {
                        e.preventDefault()
                        load(username.trim() || 'root')
                    }}
                >
                    <TextInput
                        size='xs'
                        label='User'
                        value={username}
                        onChange={e => setUsername(e.currentTarget.value)}
                        placeholder='root'
                        className='w-40'
                    />
                    <Button
                        size='xs'
                        variant='default'
                        type='submit'
                        loading={loading}
                        leftIcon={<ArrowPathIcon className='w-3.5 h-3.5' />}
                    >
                        Load
                    </Button>
                </form>
            </div>

            {data && !data.live_available && (
                <p className='text-xs text-yellow-600 dark:text-yellow-400'>
                    Guest agent not responding (or user not found), so only Cloud-Init
                    keys are shown. Keys added manually inside the server can't be
                    listed.
                </p>
            )}

            {error ? (
                <p className='text-sm text-red-500'>{error}</p>
            ) : loading && !data ? (
                <p className='text-sm text-accent-500'>Loading keys…</p>
            ) : keys.length === 0 ? (
                <p className='text-sm text-accent-500'>
                    No SSH keys installed for "{activeUser}".
                </p>
            ) : (
                <div className='divide-y divide-accent-200 border border-accent-200 rounded-md'>
                    {keys.map(k => (
                        <div
                            key={k.key}
                            className='flex items-center justify-between gap-3 p-3'
                        >
                            <div className='min-w-0'>
                                <div className='flex items-center gap-2 flex-wrap'>
                                    <span className='text-sm font-medium text-foreground truncate'>
                                        {k.comment || 'No comment'}
                                    </span>
                                    <span className='px-1.5 py-0.5 rounded bg-accent-100 border border-accent-200 text-[10px] font-mono text-accent-500'>
                                        {k.type}
                                    </span>
                                    {k.in_cloud_init && (
                                        <span className='px-1.5 py-0.5 rounded bg-accent-100 border border-accent-200 text-[10px] text-accent-500'>
                                            Cloud-Init
                                        </span>
                                    )}
                                    {k.in_vm && (
                                        <span className='px-1.5 py-0.5 rounded bg-green-500/10 border border-green-500/30 text-[10px] text-green-600 dark:text-green-400'>
                                            Active
                                        </span>
                                    )}
                                </div>
                                <p className='text-xs font-mono text-accent-500 mt-1 truncate'>
                                    {k.fingerprint}
                                </p>
                            </div>
                            <Button
                                size='xs'
                                color='red'
                                variant='light'
                                loading={removing === k.key}
                                disabled={removing !== null && removing !== k.key}
                                onClick={() => remove(k)}
                                leftIcon={<TrashIcon className='w-3.5 h-3.5' />}
                            >
                                Remove
                            </Button>
                        </div>
                    ))}
                </div>
            )}
        </Card>
    )
}
