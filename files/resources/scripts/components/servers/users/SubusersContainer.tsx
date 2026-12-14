import { ServerContext } from '@/state/server'
import useNotify from '@/util/useNotify'
import { EnvelopeIcon, PencilSquareIcon, TrashIcon, UserPlusIcon, UsersIcon } from '@heroicons/react/24/outline'
import { Badge, Modal } from '@mantine/core'
import { useMemo, useState } from 'react'
import useSWR from 'swr'

import { httpErrorToHuman } from '@/api/http'
import {
    PermissionGroup,
    Subuser,
    createSubuser,
    deleteSubuser,
    getSubusers,
    resendInvite,
    updateSubuser,
} from '@/api/server/subusers'

import Button from '@/components/elements/Button'
import Card from '@/components/elements/Card'
import Spinner from '@/components/elements/Spinner'
import Checkbox from '@/components/elements/inputs/Checkbox'
import TextInput from '@/components/elements/inputs/TextInput'
import ServerContentBlock from '@/components/servers/ServerContentBlock'

/** Permissions that can destroy data or lock the owner out. */
const DANGEROUS = new Set(['settings.reinstall', 'backups.restore', 'backups.delete', 'files.delete', 'power.stop'])

const PRESETS: { label: string; permissions: (all: string[]) => string[] }[] = [
    {
        label: 'Read only',
        permissions: all => all.filter(p => /\.view$|^files\.read$/.test(p)),
    },
    {
        label: 'Developer',
        permissions: () => [
            'power.start',
            'power.restart',
            'console',
            'files.read',
            'files.write',
            'apps.view',
            'apps.install',
            'backups.view',
            'backups.create',
            'activity.view',
        ],
    },
    {
        label: 'Backups only',
        permissions: () => ['backups.view', 'backups.create', 'schedules.view', 'schedules.manage'],
    },
    {
        label: 'Everything except reinstall',
        permissions: all => all.filter(p => p !== 'settings.reinstall'),
    },
]

const InviteStatus = ({ s }: { s: Subuser }) => {
    if (s.status === 'accepted') {
        return (
            <span className='px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'>
                Accepted
            </span>
        )
    }
    if (s.status === 'pending') {
        return (
            <span
                className='px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-600 dark:text-amber-400'
                title={s.invite_expires_at ? `Invitation link valid until ${new Date(s.invite_expires_at).toLocaleString()}` : undefined}
            >
                Pending
            </span>
        )
    }
    return (
        <span
            className='px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-500/15 text-red-600 dark:text-red-400'
            title='The invitation was not accepted within 24 hours'
        >
            Not Accepted
        </span>
    )
}

const formatDate = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : '—'

const SubusersContainer = () => {
    const uuid = ServerContext.useStoreState(state => state.server.data!.uuid)
    const notify = useNotify()
    const { data, mutate } = useSWR(['server:subusers', uuid], () => getSubusers(uuid))

    const [editing, setEditing] = useState<Subuser | null>(null)
    const [open, setOpen] = useState(false)
    const [email, setEmail] = useState('')
    const [selected, setSelected] = useState<string[]>([])
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [removing, setRemoving] = useState<Subuser | null>(null)
    const [busy, setBusy] = useState(false)
    const [resending, setResending] = useState<number | null>(null)

    const resend = async (s: Subuser) => {
        setResending(s.id)
        try {
            await resendInvite(uuid, s.id)
            notify({ message: `A new invitation was sent to ${s.user.email} (valid 24 hours)`, color: 'green' })
            mutate()
        } catch (e) {
            notify({ message: httpErrorToHuman(e), color: 'red' })
        } finally {
            setResending(null)
        }
    }

    const groups: [string, PermissionGroup][] = useMemo(
        () => Object.entries(data?.meta.groups ?? {}),
        [data]
    )
    const allPermissions = useMemo(
        () => groups.flatMap(([, g]) => Object.keys(g.permissions)),
        [groups]
    )

    const summary = (perms: string[]) =>
        groups.filter(([, g]) => Object.keys(g.permissions).some(p => perms.includes(p))).map(([, g]) => g.label)

    const openAdd = () => {
        setEditing(null)
        setEmail('')
        setSelected(PRESETS[1].permissions(allPermissions))
        setError(null)
        setOpen(true)
    }
    const openEdit = (s: Subuser) => {
        setEditing(s)
        setEmail(s.user.email)
        setSelected(s.permissions)
        setError(null)
        setOpen(true)
    }

    const togglePermission = (p: string) =>
        setSelected(sel => (sel.includes(p) ? sel.filter(x => x !== p) : [...sel, p]))

    const toggleGroup = (keys: string[]) =>
        setSelected(sel => {
            const allOn = keys.every(k => sel.includes(k))
            return allOn ? sel.filter(x => !keys.includes(x)) : Array.from(new Set([...sel, ...keys]))
        })

    const save = async () => {
        setSaving(true)
        setError(null)
        try {
            if (editing) {
                await updateSubuser(uuid, editing.id, selected)
                notify({ message: 'Permissions updated', color: 'green' })
            } else {
                await createSubuser(uuid, email.trim(), selected)
                notify({ message: `Access shared with ${email.trim()}. They have been emailed.`, color: 'green' })
            }
            setOpen(false)
            mutate()
        } catch (e) {
            setError(httpErrorToHuman(e))
        } finally {
            setSaving(false)
        }
    }

    const remove = async () => {
        if (!removing) return
        setBusy(true)
        try {
            await deleteSubuser(uuid, removing.id)
            notify({ message: `${removing.user.email} no longer has access`, color: 'green' })
            setRemoving(null)
            mutate()
        } catch (e) {
            notify({ message: httpErrorToHuman(e), color: 'red' })
        } finally {
            setBusy(false)
        }
    }

    return (
        <ServerContentBlock title='Users'>
            <div className='mb-6 flex flex-wrap items-start justify-between gap-4'>
                <div>
                    <h1 className='text-2xl font-semibold text-foreground'>Users</h1>
                    <p className='description-small mt-1'>
                        Give teammates access to this server. They sign in with their own account and only see
                        what you allow.
                    </p>
                </div>
                <Button
                    size='sm'
                    variant='filled'
                    onClick={openAdd}
                    disabled={!data || data.data.length >= data.meta.max}
                >
                    <span className='inline-flex items-center gap-1.5'>
                        <UserPlusIcon className='w-3.5 h-3.5' />
                        <span>Add user</span>
                    </span>
                </Button>
            </div>

            {!data ? (
                <Spinner />
            ) : data.data.length === 0 ? (
                <Card className='!p-8 text-center'>
                    <UsersIcon className='w-8 h-8 text-accent-400 mx-auto' />
                    <p className='text-sm font-medium text-foreground mt-3'>Only you have access</p>
                    <p className='text-xs text-accent-500 mt-1'>
                        Add a teammate by email. If they don't have an account yet, they get an invitation to set
                        a password.
                    </p>
                </Card>
            ) : (
                <Card className='!p-0 overflow-hidden'>
                    {data.data.map(s => {
                        const labels = summary(s.permissions)
                        return (
                            <div
                                key={s.id}
                                className='flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3 border-b border-accent-200 last:border-0'
                            >
                                <div className='flex items-center gap-3 flex-1 min-w-0'>
                                    <div className='h-9 w-9 rounded-full bg-accent-100 border border-accent-200 grid place-items-center text-sm font-semibold text-foreground shrink-0'>
                                        {(s.user.name || s.user.email).charAt(0).toUpperCase()}
                                    </div>
                                    <div className='min-w-0'>
                                        <div className='flex items-center gap-2 min-w-0'>
                                            <p className='text-sm font-medium text-foreground truncate'>
                                                {s.user.name || s.user.email}
                                            </p>
                                            <InviteStatus s={s} />
                                        </div>
                                        <p className='text-xs text-accent-500 truncate'>{s.user.email}</p>
                                    </div>
                                </div>
                                <div className='flex flex-wrap gap-1 sm:max-w-sm'>
                                    {labels.slice(0, 4).map(l => (
                                        <Badge key={l} size='xs' variant='light' color='gray'>
                                            {l}
                                        </Badge>
                                    ))}
                                    {labels.length > 4 && (
                                        <Badge size='xs' variant='light' color='gray'>
                                            +{labels.length - 4}
                                        </Badge>
                                    )}
                                </div>
                                <p className='text-xs text-accent-500 sm:w-28 shrink-0'>Added {formatDate(s.created_at)}</p>
                                <div className='flex gap-2 shrink-0'>
                                    {s.status === 'not_accepted' && (
                                        <Button
                                            size='sm'
                                            loading={resending === s.id}
                                            onClick={() => resend(s)}
                                            title='Send a new 24-hour invitation link'
                                        >
                                            <span className='inline-flex items-center gap-1.5'>
                                                <EnvelopeIcon className='w-3.5 h-3.5' />
                                                <span>Resend</span>
                                            </span>
                                        </Button>
                                    )}
                                    <Button size='sm' onClick={() => openEdit(s)}>
                                        <span className='inline-flex items-center gap-1.5'>
                                            <PencilSquareIcon className='w-3.5 h-3.5' />
                                            <span>Permissions</span>
                                        </span>
                                    </Button>
                                    <Button size='sm' color='danger' onClick={() => setRemoving(s)} title='Remove access'>
                                        <TrashIcon className='w-4 h-4' />
                                    </Button>
                                </div>
                            </div>
                        )
                    })}
                </Card>
            )}

            <Modal
                opened={open}
                onClose={() => setOpen(false)}
                title={editing ? `Permissions for ${editing.user.email}` : 'Add user'}
                size='xl'
            >
                <div className='space-y-4'>
                    {!editing && (
                        <TextInput
                            label='Email address'
                            placeholder='teammate@company.com'
                            type='email'
                            value={email}
                            onChange={e => setEmail(e.currentTarget.value)}
                        />
                    )}

                    <div className='flex flex-wrap items-center gap-2'>
                        <span className='text-xs text-accent-500 mr-1'>Quick select:</span>
                        {PRESETS.map(p => (
                            <button
                                key={p.label}
                                type='button'
                                onClick={() => setSelected(p.permissions(allPermissions))}
                                className='px-2.5 py-1 rounded border border-accent-200 text-xs text-accent-500 hover:text-foreground hover:border-foreground transition-colors'
                            >
                                {p.label}
                            </button>
                        ))}
                        <button
                            type='button'
                            onClick={() => setSelected([])}
                            className='px-2.5 py-1 rounded border border-accent-200 text-xs text-accent-500 hover:text-foreground hover:border-foreground transition-colors'
                        >
                            Clear
                        </button>
                    </div>

                    <div className='grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[55vh] overflow-y-auto pr-1'>
                        {groups.map(([key, g]) => {
                            const keys = Object.keys(g.permissions)
                            const on = keys.filter(k => selected.includes(k)).length
                            return (
                                <div key={key} className='rounded-lg border border-accent-200 p-3'>
                                    <Checkbox
                                        label={<span className='text-sm font-medium text-foreground'>{g.label}</span>}
                                        checked={on === keys.length}
                                        indeterminate={on > 0 && on < keys.length}
                                        onChange={() => toggleGroup(keys)}
                                    />
                                    <p className='text-xs text-accent-500 mt-1 ml-7'>{g.description}</p>
                                    <div className='mt-2 ml-7 space-y-1.5'>
                                        {Object.entries(g.permissions).map(([perm, label]) => (
                                            <Checkbox
                                                key={perm}
                                                checked={selected.includes(perm)}
                                                onChange={() => togglePermission(perm)}
                                                label={
                                                    <span className='inline-flex items-center gap-1.5 text-xs text-foreground'>
                                                        {label}
                                                        {DANGEROUS.has(perm) && (
                                                            <Badge size='xs' color='red' variant='light'>
                                                                Risky
                                                            </Badge>
                                                        )}
                                                    </span>
                                                }
                                            />
                                        ))}
                                    </div>
                                </div>
                            )
                        })}
                    </div>

                    <p className='text-xs text-accent-500'>
                        Overview (status and usage) is always visible. Managing users stays with you, the owner.
                    </p>

                    {error && <p className='text-xs text-error'>{error}</p>}

                    <div className='flex items-center justify-between gap-2 pt-1'>
                        <span className='text-xs text-accent-500'>
                            {selected.length} of {allPermissions.length} permissions
                        </span>
                        <div className='flex gap-2'>
                            <Button size='sm' onClick={() => setOpen(false)}>
                                Cancel
                            </Button>
                            <Button
                                size='sm'
                                variant='filled'
                                loading={saving}
                                disabled={selected.length === 0 || (!editing && !email.includes('@'))}
                                onClick={save}
                            >
                                {editing ? 'Save permissions' : 'Share access'}
                            </Button>
                        </div>
                    </div>
                </div>
            </Modal>

            <Modal opened={Boolean(removing)} onClose={() => setRemoving(null)} title='Remove access' size='sm'>
                <p className='text-sm text-accent-500'>
                    <span className='text-foreground font-medium'>{removing?.user.email}</span> will immediately lose
                    access to this server.
                    {removing?.status === 'accepted'
                        ? ' Their account is not deleted.'
                        : ' The invitation is cancelled and the link stops working.'}
                </p>
                <div className='flex justify-end gap-2 mt-5'>
                    <Button size='sm' onClick={() => setRemoving(null)}>
                        Cancel
                    </Button>
                    <Button size='sm' variant='filled' color='danger' loading={busy} onClick={remove}>
                        Remove
                    </Button>
                </div>
            </Modal>
        </ServerContentBlock>
    )
}

export default SubusersContainer
