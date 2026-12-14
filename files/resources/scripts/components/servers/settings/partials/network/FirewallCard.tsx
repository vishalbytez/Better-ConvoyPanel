import http, { httpErrorToHuman } from '@/api/http'
import Card from '@/components/elements/Card'
import { ServerContext } from '@/state/server'
import {
    GlobeAltIcon,
    PlusIcon,
    ShieldCheckIcon,
    TrashIcon,
} from '@heroicons/react/24/outline'
import { Button, Loader, Select, Switch, TextInput } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { useCallback, useEffect, useState } from 'react'

interface FirewallRule {
    pos: number
    type: string
    action: string
    proto?: string
    dport?: string
    source?: string
    comment?: string
    enable?: number
}

interface FirewallState {
    internet_enabled: boolean
    firewall_enabled: boolean
    policy_in: 'ACCEPT' | 'DROP' | 'REJECT'
    policy_out: 'ACCEPT' | 'DROP' | 'REJECT'
    rules: FirewallRule[]
}

export default function FirewallCard() {
    const uuid = ServerContext.useStoreState(state => state.server.data!.uuid)
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [state, setState] = useState<FirewallState | null>(null)

    const [ruleType, setRuleType] = useState<'in' | 'out'>('in')
    const [ruleAction, setRuleAction] = useState<'ACCEPT' | 'DROP' | 'REJECT'>('ACCEPT')
    const [ruleProto, setRuleProto] = useState<'tcp' | 'udp' | 'icmp'>('tcp')
    const [rulePort, setRulePort] = useState('')
    const [ruleSource, setRuleSource] = useState('')
    const [ruleComment, setRuleComment] = useState('')
    const [addingRule, setAddingRule] = useState(false)

    const load = useCallback(async () => {
        try {
            const { data } = await http.get(
                `/api/client/servers/${uuid}/settings/network/firewall`
            )
            setState(data.data)
        } catch (err: any) {
            showNotification({
                title: 'Failed to load firewall settings',
                message: httpErrorToHuman(err),
                color: 'red',
            })
        } finally {
            setLoading(false)
        }
    }, [uuid])

    useEffect(() => {
        load()
    }, [load])

    const toggleInternet = async (enabled: boolean) => {
        setSaving(true)
        try {
            await http.put(
                `/api/client/servers/${uuid}/settings/network/internet`,
                { enabled }
            )
            setState(prev => (prev ? { ...prev, internet_enabled: enabled } : prev))
            showNotification({
                message: enabled ? 'Internet access enabled.' : 'Internet access disconnected.',
                color: enabled ? 'teal' : 'yellow',
            })
        } catch (err: any) {
            showNotification({
                title: 'Failed to toggle internet',
                message: httpErrorToHuman(err),
                color: 'red',
            })
        } finally {
            setSaving(false)
        }
    }

    const updateFirewallOptions = async (patch: Partial<FirewallState>) => {
        if (!state) return
        const next = { ...state, ...patch }
        setSaving(true)
        try {
            await http.put(
                `/api/client/servers/${uuid}/settings/network/firewall`,
                {
                    firewall_enabled: next.firewall_enabled,
                    policy_in: next.policy_in,
                    policy_out: next.policy_out,
                }
            )
            setState(next)
            showNotification({ message: 'Firewall settings saved.', color: 'teal' })
        } catch (err: any) {
            showNotification({
                title: 'Firewall update failed',
                message: httpErrorToHuman(err),
                color: 'red',
            })
        } finally {
            setSaving(false)
        }
    }

    const addRule = async () => {
        setAddingRule(true)
        try {
            await http.post(
                `/api/client/servers/${uuid}/settings/network/firewall/rules`,
                {
                    type: ruleType,
                    action: ruleAction,
                    proto: ruleProto,
                    dport: rulePort.trim() || undefined,
                    source: ruleSource.trim() || undefined,
                    comment: ruleComment.trim() || undefined,
                }
            )
            setRulePort('')
            setRuleSource('')
            setRuleComment('')
            await load()
            showNotification({ message: 'Firewall rule added.', color: 'teal' })
        } catch (err: any) {
            showNotification({
                title: 'Failed to add rule',
                message: httpErrorToHuman(err),
                color: 'red',
            })
        } finally {
            setAddingRule(false)
        }
    }

    const deleteRule = async (pos: number) => {
        try {
            await http.delete(
                `/api/client/servers/${uuid}/settings/network/firewall/rules/${pos}`
            )
            await load()
            showNotification({ message: 'Rule deleted.', color: 'teal' })
        } catch (err: any) {
            showNotification({
                title: 'Delete failed',
                message: httpErrorToHuman(err),
                color: 'red',
            })
        }
    }

    if (loading) {
        return (
            <Card className='flex items-center justify-center py-10'>
                <Loader size='sm' />
            </Card>
        )
    }

    if (!state) return null

    return (
        <Card className='space-y-5'>
            <div className='grid grid-cols-1 md:grid-cols-2 gap-4 pb-4 border-b border-accent-200'>
                <div className='flex items-center justify-between gap-3 p-3.5 rounded-lg bg-accent-100/50 border border-accent-200'>
                    <div className='flex items-center gap-3'>
                        <GlobeAltIcon className='w-5 h-5 text-foreground shrink-0' />
                        <div>
                            <p className='text-sm font-semibold text-foreground'>
                                Internet Access
                            </p>
                            <p className='text-xs text-accent-500'>
                                {state.internet_enabled
                                    ? 'Network interface (net0) is connected'
                                    : 'Network interface link is disconnected'}
                            </p>
                        </div>
                    </div>
                    <Switch
                        checked={state.internet_enabled}
                        disabled={saving}
                        onChange={e => toggleInternet(e.currentTarget.checked)}
                    />
                </div>

                <div className='flex items-center justify-between gap-3 p-3.5 rounded-lg bg-accent-100/50 border border-accent-200'>
                    <div className='flex items-center gap-3'>
                        <ShieldCheckIcon className='w-5 h-5 text-foreground shrink-0' />
                        <div>
                            <p className='text-sm font-semibold text-foreground'>
                                Firewall Protection
                            </p>
                            <p className='text-xs text-accent-500'>
                                {state.firewall_enabled
                                    ? 'VM firewall is active'
                                    : 'Firewall is currently disabled'}
                            </p>
                        </div>
                    </div>
                    <Switch
                        checked={state.firewall_enabled}
                        disabled={saving}
                        onChange={e =>
                            updateFirewallOptions({
                                firewall_enabled: e.currentTarget.checked,
                            })
                        }
                    />
                </div>
            </div>

            <div className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
                <Select
                    label='Default Inbound Policy'
                    value={state.policy_in}
                    disabled={saving}
                    onChange={val =>
                        val && updateFirewallOptions({ policy_in: val as any })
                    }
                    data={[
                        { value: 'ACCEPT', label: 'ACCEPT (Allow all incoming)' },
                        { value: 'DROP', label: 'DROP (Block unlisted incoming)' },
                        { value: 'REJECT', label: 'REJECT' },
                    ]}
                />
                <Select
                    label='Default Outbound Policy'
                    value={state.policy_out}
                    disabled={saving}
                    onChange={val =>
                        val && updateFirewallOptions({ policy_out: val as any })
                    }
                    data={[
                        { value: 'ACCEPT', label: 'ACCEPT (Allow all outgoing)' },
                        { value: 'DROP', label: 'DROP (Block unlisted outgoing)' },
                        { value: 'REJECT', label: 'REJECT' },
                    ]}
                />
            </div>

            {/* Add Firewall Rule */}
            <div className='pt-3 border-t border-accent-200 space-y-3'>
                <h3 className='text-sm font-semibold text-foreground'>
                    Firewall Rules
                </h3>
                <div className='grid grid-cols-2 sm:grid-cols-6 gap-2 items-end'>
                    <Select
                        label='Direction'
                        size='xs'
                        value={ruleType}
                        onChange={v => setRuleType((v as 'in' | 'out') || 'in')}
                        data={[
                            { value: 'in', label: 'Inbound' },
                            { value: 'out', label: 'Outbound' },
                        ]}
                    />
                    <Select
                        label='Action'
                        size='xs'
                        value={ruleAction}
                        onChange={v => setRuleAction((v as any) || 'ACCEPT')}
                        data={[
                            { value: 'ACCEPT', label: 'ACCEPT' },
                            { value: 'DROP', label: 'DROP' },
                            { value: 'REJECT', label: 'REJECT' },
                        ]}
                    />
                    <Select
                        label='Protocol'
                        size='xs'
                        value={ruleProto}
                        onChange={v => setRuleProto((v as any) || 'tcp')}
                        data={[
                            { value: 'tcp', label: 'TCP' },
                            { value: 'udp', label: 'UDP' },
                            { value: 'icmp', label: 'ICMP' },
                        ]}
                    />
                    <TextInput
                        label='Port'
                        size='xs'
                        placeholder='22, 80, 443'
                        value={rulePort}
                        onChange={e => setRulePort(e.currentTarget.value)}
                    />
                    <TextInput
                        label='Source IP'
                        size='xs'
                        placeholder='Any / CIDR'
                        value={ruleSource}
                        onChange={e => setRuleSource(e.currentTarget.value)}
                    />
                    <Button
                        size='xs'
                        loading={addingRule}
                        leftIcon={<PlusIcon className='w-3.5 h-3.5' />}
                        onClick={addRule}
                    >
                        Add Rule
                    </Button>
                </div>

                {state.rules.length === 0 ? (
                    <p className='text-xs text-accent-400 py-3'>
                        No custom firewall rules configured.
                    </p>
                ) : (
                    <div className='overflow-x-auto border border-accent-200 rounded-md'>
                        <table className='w-full text-left text-xs'>
                            <thead className='bg-accent-100/60 border-b border-accent-200 text-accent-500'>
                                <tr>
                                    <th className='px-3 py-2'>Dir</th>
                                    <th className='px-3 py-2'>Action</th>
                                    <th className='px-3 py-2'>Proto</th>
                                    <th className='px-3 py-2'>Port</th>
                                    <th className='px-3 py-2'>Source</th>
                                    <th className='px-3 py-2 text-right'></th>
                                </tr>
                            </thead>
                            <tbody className='divide-y divide-accent-200'>
                                {state.rules.map(r => (
                                    <tr key={r.pos}>
                                        <td className='px-3 py-2 uppercase font-mono'>{r.type}</td>
                                        <td className='px-3 py-2 font-semibold'>{r.action}</td>
                                        <td className='px-3 py-2 uppercase font-mono'>{r.proto || 'ANY'}</td>
                                        <td className='px-3 py-2 font-mono'>{r.dport || 'ALL'}</td>
                                        <td className='px-3 py-2 font-mono'>{r.source || 'ANY'}</td>
                                        <td className='px-3 py-2 text-right'>
                                            <button
                                                type='button'
                                                onClick={() => deleteRule(r.pos)}
                                                className='p-1 rounded bg-transparent border-0 text-accent-400 hover:text-rose-500 cursor-pointer'
                                            >
                                                <TrashIcon className='w-4 h-4' />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </Card>
    )
}
