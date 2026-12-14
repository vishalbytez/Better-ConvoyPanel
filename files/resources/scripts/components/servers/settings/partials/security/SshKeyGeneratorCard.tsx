import { SSH_KEYS_CHANGED_EVENT } from '@/components/servers/settings/partials/security/InstalledSshKeysCard'
import http, { httpErrorToHuman } from '@/api/http'
import Card from '@/components/elements/Card'
import { ServerContext } from '@/state/server'
import {
    ArrowDownTrayIcon,
    ClipboardDocumentIcon,
    KeyIcon,
} from '@heroicons/react/24/outline'
import { Button, Select, TextInput } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { useState } from 'react'

interface GeneratedKey {
    algorithm: 'ed25519' | 'rsa'
    public_key: string
    private_key: string
    fingerprint: string
}

export default function SshKeyGeneratorCard() {
    const server = ServerContext.useStoreState(state => state.server.data!)
    const uuid = server.uuid

    const [algorithm, setAlgorithm] = useState<'ed25519' | 'rsa'>('ed25519')
    const [comment, setComment] = useState(`convoy-${server.id}`)
    const [username, setUsername] = useState('root')
    const [generating, setGenerating] = useState(false)
    const [installing, setInstalling] = useState(false)
    const [result, setResult] = useState<GeneratedKey | null>(null)

    const generate = async () => {
        setGenerating(true)
        try {
            const { data } = await http.post(
                `/api/client/servers/${uuid}/settings/auth/generate-ssh-key`,
                { algorithm, comment }
            )
            setResult(data.data)
            showNotification({ message: 'SSH key pair generated.', color: 'teal' })
        } catch (err: any) {
            showNotification({
                title: 'Generation failed',
                message: httpErrorToHuman(err),
                color: 'red',
            })
        } finally {
            setGenerating(false)
        }
    }

    const installKey = async () => {
        if (!result) return
        setInstalling(true)
        try {
            const { data } = await http.post(
                `/api/client/servers/${uuid}/settings/auth/install-ssh-key`,
                {
                    public_key: result.public_key,
                    username: username.trim() || 'root',
                }
            )
            window.dispatchEvent(new Event(SSH_KEYS_CHANGED_EVENT))
            showNotification({
                message: data.data?.applied_live
                    ? `Public key installed for "${username.trim() || 'root'}" (active immediately).`
                    : 'Public key saved to server Cloud-Init SSH keys.',
                color: 'teal',
            })
        } catch (err: any) {
            showNotification({
                title: 'Install failed',
                message: httpErrorToHuman(err),
                color: 'red',
            })
        } finally {
            setInstalling(false)
        }
    }

    const downloadPrivateKey = () => {
        if (!result) return
        const blob = new Blob([result.private_key], { type: 'text/plain;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${server.hostname || server.id}_${result.algorithm}.pem`
        a.click()
        URL.revokeObjectURL(url)
    }

    const copyText = async (text: string, label: string) => {
        try {
            await navigator.clipboard.writeText(text)
            showNotification({ message: `${label} copied.`, color: 'teal' })
        } catch {
            showNotification({ message: 'Clipboard copy failed.', color: 'red' })
        }
    }

    return (
        <Card className='space-y-4'>
            <div className='flex items-center justify-between gap-3'>
                <div>
                    <h2 className='text-base font-semibold text-foreground flex items-center gap-2'>
                        <KeyIcon className='w-4 h-4 text-foreground' />
                        SSH Key Generator
                    </h2>
                    <p className='text-xs text-accent-500 mt-0.5'>
                        Generate a new Ed25519 or RSA 4096 SSH key pair and install it directly onto this server.
                    </p>
                </div>
            </div>

            <div className='grid grid-cols-1 md:grid-cols-3 gap-3'>
                <Select
                    label='Key Type'
                    value={algorithm}
                    onChange={val => setAlgorithm((val as 'ed25519' | 'rsa') || 'ed25519')}
                    data={[
                        { value: 'ed25519', label: 'Ed25519 (Recommended)' },
                        { value: 'rsa', label: 'RSA 4096-bit' },
                    ]}
                />
                <TextInput
                    label='Target User'
                    value={username}
                    onChange={e => setUsername(e.currentTarget.value)}
                    placeholder='root'
                />
                <TextInput
                    label='Comment'
                    value={comment}
                    onChange={e => setComment(e.currentTarget.value)}
                    placeholder='my-laptop'
                />
            </div>

            <div className='flex items-center gap-2'>
                <Button size='sm' loading={generating} onClick={generate}>
                    Generate Key Pair
                </Button>
                {result && (
                    <>
                        <Button
                            size='sm'
                            variant='outline'
                            leftIcon={<ArrowDownTrayIcon className='w-4 h-4' />}
                            onClick={downloadPrivateKey}
                        >
                            Download Private Key
                        </Button>
                        <Button
                            size='sm'
                            color='teal'
                            loading={installing}
                            onClick={installKey}
                        >
                            Install on Server
                        </Button>
                    </>
                )}
            </div>

            {result && (
                <div className='space-y-3 pt-2 border-t border-accent-200'>
                    <p className='text-xs font-mono text-accent-500'>
                        Fingerprint: {result.fingerprint}
                    </p>
                    <div>
                        <div className='flex items-center justify-between mb-1'>
                            <span className='text-xs font-medium text-foreground'>
                                Public Key
                            </span>
                            <button
                                type='button'
                                onClick={() => copyText(result.public_key, 'Public key')}
                                className='inline-flex items-center gap-1 px-2 py-0.5 rounded bg-transparent border-0 text-xs text-accent-500 hover:text-foreground hover:bg-accent-100 cursor-pointer'
                            >
                                <ClipboardDocumentIcon className='w-3.5 h-3.5' />
                                Copy
                            </button>
                        </div>
                        <textarea
                            readOnly
                            rows={2}
                            value={result.public_key}
                            className='w-full rounded-md bg-background border border-accent-200 p-2 text-xs font-mono text-foreground focus:outline-none'
                        />
                    </div>
                    <div>
                        <div className='flex items-center justify-between mb-1'>
                            <span className='text-xs font-medium text-foreground'>
                                Private Key (download &amp; store safely — not saved on panel)
                            </span>
                            <button
                                type='button'
                                onClick={() => copyText(result.private_key, 'Private key')}
                                className='inline-flex items-center gap-1 px-2 py-0.5 rounded bg-transparent border-0 text-xs text-accent-500 hover:text-foreground hover:bg-accent-100 cursor-pointer'
                            >
                                <ClipboardDocumentIcon className='w-3.5 h-3.5' />
                                Copy
                            </button>
                        </div>
                        <textarea
                            readOnly
                            rows={4}
                            value={result.private_key}
                            className='w-full rounded-md bg-background border border-accent-200 p-2 text-xs font-mono text-foreground focus:outline-none'
                        />
                    </div>
                </div>
            )}
        </Card>
    )
}
