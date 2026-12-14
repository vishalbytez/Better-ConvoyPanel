import useNotify from '@/util/useNotify'
import {
    CheckCircleIcon,
    ExclamationTriangleIcon,
} from '@heroicons/react/24/outline'
import { Checkbox, Modal, Select, TextInput } from '@mantine/core'
import { useEffect, useState } from 'react'

import {
    ProvisionCheckResponse,
    getProvisionCheck,
    retryServerProvision,
} from '@/api/admin/servers/adminServerActions'

import Button from '@/components/elements/Button'
import Spinner from '@/components/elements/Spinner'

interface Props {
    open: boolean
    onClose: () => void
    serverId: string | null
    serverName?: string
    onSuccess?: (result: { vmid: number; mode: string }) => void
}

const RetryProvisionModal = ({
    open,
    onClose,
    serverId,
    serverName,
    onSuccess,
}: Props) => {
    const notify = useNotify()
    const [loading, setLoading] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [check, setCheck] = useState<ProvisionCheckResponse | null>(null)
    const [error, setError] = useState<string | null>(null)

    const [templateUuid, setTemplateUuid] = useState<string>('')
    const [password, setPassword] = useState<string>('')
    const [startOnCompletion, setStartOnCompletion] = useState<boolean>(true)
    const [regenerateVmid, setRegenerateVmid] = useState<boolean>(false)
    const [existingMode, setExistingMode] = useState<'sync' | 'rebuild'>('sync')

    useEffect(() => {
        if (!open || !serverId) return
        setLoading(true)
        setError(null)
        setCheck(null)

        getProvisionCheck(serverId)
            .then(res => {
                setCheck(res)
                const defaultTpl =
                    res.suggested_template_uuid ||
                    res.templates[0]?.uuid ||
                    ''
                setTemplateUuid(defaultTpl)
            })
            .catch(() => {
                setError('Failed to check Proxmox VM config status.')
            })
            .finally(() => setLoading(false))
    }, [open, serverId])

    const handleSubmit = async () => {
        if (!serverId || !templateUuid || !check) return
        setSubmitting(true)
        try {
            const mode = check.config_exists ? existingMode : 'create'
            const res = await retryServerProvision(serverId, {
                template_uuid: templateUuid,
                account_password: password.trim() ? password.trim() : undefined,
                start_on_completion: startOnCompletion,
                regenerate_vmid: regenerateVmid,
                mode,
            })
            notify({
                message: `Provisioning job dispatched (${res.mode.toUpperCase()}, VMID #${res.vmid}).`,
                color: 'green',
            })
            onSuccess?.(res)
            onClose()
        } catch (err: any) {
            const msg =
                err?.response?.data?.message ||
                'Failed to dispatch VM creation order.'
            notify({ message: msg, color: 'red' })
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <Modal
            opened={open}
            onClose={onClose}
            title={`Retry / Re-Provision VM${serverName ? ` — ${serverName}` : ''}`}
            size='lg'
        >
            {loading ? (
                <div className='py-8'>
                    <Spinner />
                </div>
            ) : error ? (
                <p className='text-sm text-error py-4'>{error}</p>
            ) : check ? (
                <div className='space-y-4'>
                    <div
                        className={`p-3 rounded border text-xs flex items-start gap-2.5 ${
                            !check.proxmox_reachable
                                ? 'border-error bg-error-lighter text-error-dark'
                                : !check.config_exists
                                  ? 'border-warning bg-warning-lighter text-warning-dark'
                                  : 'border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-300'
                        }`}
                    >
                        {check.config_exists && check.proxmox_reachable ? (
                            <CheckCircleIcon className='w-4 h-4 shrink-0 mt-0.5' />
                        ) : (
                            <ExclamationTriangleIcon className='w-4 h-4 shrink-0 mt-0.5' />
                        )}
                        <div>
                            <p className='font-semibold'>{check.message}</p>
                            {!check.config_exists && check.proxmox_reachable && (
                                <p className='mt-0.5 opacity-90'>
                                    No VM config found on Proxmox. Submitting
                                    will send a new VM creation order to
                                    Proxmox.
                                </p>
                            )}
                        </div>
                    </div>

                    {check.templates.length === 0 ? (
                        <p className='text-sm text-error'>
                            No templates found on this server&apos;s node. Add a
                            template on the node first.
                        </p>
                    ) : (
                        <>
                            <Select
                                label='OS Template'
                                required
                                value={templateUuid}
                                onChange={val => setTemplateUuid(val || '')}
                                data={check.templates.map(t => ({
                                    value: t.uuid,
                                    label: `${t.group_name} / ${t.name} (VMID ${t.vmid})`,
                                }))}
                            />

                            {check.config_exists && (
                                <Select
                                    label='Action (VM Config Already Exists)'
                                    value={existingMode}
                                    onChange={val =>
                                        setExistingMode(
                                            (val as 'sync' | 'rebuild') ||
                                                'sync'
                                        )
                                    }
                                    data={[
                                        {
                                            value: 'sync',
                                            label: 'Sync Existing VM Config & Finish Setup',
                                        },
                                        {
                                            value: 'rebuild',
                                            label: 'Delete Existing VM & Create Fresh VM',
                                        },
                                    ]}
                                />
                            )}

                            <TextInput
                                label='New Root / Administrator Password (Optional)'
                                placeholder='Leave blank to keep template default'
                                value={password}
                                onChange={e =>
                                    setPassword(e.currentTarget.value)
                                }
                            />

                            <div className='space-y-2 pt-1'>
                                {!check.config_exists && (
                                    <Checkbox
                                        label={`Assign a fresh VMID (currently #${check.vmid})`}
                                        checked={regenerateVmid}
                                        onChange={e =>
                                            setRegenerateVmid(
                                                e.currentTarget.checked
                                            )
                                        }
                                    />
                                )}
                                <Checkbox
                                    label='Start VM automatically after creation'
                                    checked={startOnCompletion}
                                    onChange={e =>
                                        setStartOnCompletion(
                                            e.currentTarget.checked
                                        )
                                    }
                                />
                            </div>

                            <div className='flex justify-end gap-2 pt-3 border-t border-accent-200'>
                                <Button onClick={onClose} size='sm'>
                                    Cancel
                                </Button>
                                <Button
                                    variant='filled'
                                    size='sm'
                                    loading={submitting}
                                    disabled={
                                        !check.proxmox_reachable ||
                                        !templateUuid
                                    }
                                    onClick={handleSubmit}
                                >
                                    {!check.config_exists
                                        ? 'Create New VM on Proxmox'
                                        : existingMode === 'rebuild'
                                          ? 'Rebuild VM on Proxmox'
                                          : 'Sync VM on Proxmox'}
                                </Button>
                            </div>
                        </>
                    )}
                </div>
            ) : null}
        </Modal>
    )
}

export default RetryProvisionModal
