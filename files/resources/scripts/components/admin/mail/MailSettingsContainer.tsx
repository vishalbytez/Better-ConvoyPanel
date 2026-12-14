import http, { httpErrorToHuman } from '@/api/http'
import Card from '@/components/elements/Card'
import PageContentBlock from '@/components/elements/PageContentBlock'
import { useStoreState } from '@/state'
import { EnvelopeIcon, PaperAirplaneIcon } from '@heroicons/react/24/outline'
import { Button, Loader, NumberInput, PasswordInput, Select, TextInput } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { useEffect, useState } from 'react'

interface MailConfig {
    mailer: 'smtp' | 'sendmail' | 'log'
    host: string
    port: number
    username: string
    has_password: boolean
    encryption: 'tls' | 'ssl' | 'none'
    from_address: string
    from_name: string
}

const PRESETS = [
    { label: 'Gmail', host: 'smtp.gmail.com', port: 587, encryption: 'tls' as const },
    { label: 'Zoho', host: 'smtp.zoho.com', port: 465, encryption: 'ssl' as const },
    { label: 'Brevo', host: 'smtp-relay.brevo.com', port: 587, encryption: 'tls' as const },
    { label: 'Resend', host: 'smtp.resend.com', port: 465, encryption: 'ssl' as const },
    { label: 'Mailgun', host: 'smtp.mailgun.org', port: 587, encryption: 'tls' as const },
    { label: 'Hostinger', host: 'smtp.hostinger.com', port: 465, encryption: 'ssl' as const },
]

export default function MailSettingsContainer() {
    const adminEmail = useStoreState(state => state.user.data?.email || '')
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [testing, setTesting] = useState(false)

    const [mailer, setMailer] = useState<'smtp' | 'sendmail' | 'log'>('smtp')
    const [host, setHost] = useState('')
    const [port, setPort] = useState<number>(587)
    const [encryption, setEncryption] = useState<'tls' | 'ssl' | 'none'>('tls')
    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [hasPassword, setHasPassword] = useState(false)
    const [fromAddress, setFromAddress] = useState('')
    const [fromName, setFromName] = useState('Convoy')
    const [testTo, setTestTo] = useState(adminEmail)

    useEffect(() => {
        http.get('/api/admin/mail')
            .then(({ data }) => {
                const d = data.data as MailConfig
                setMailer(d.mailer || 'smtp')
                setHost(d.host || '')
                setPort(d.port || 587)
                setEncryption(d.encryption || 'tls')
                setUsername(d.username || '')
                setHasPassword(Boolean(d.has_password))
                setFromAddress(d.from_address || '')
                setFromName(d.from_name || 'Convoy')
            })
            .catch(err => {
                showNotification({
                    title: 'Failed to load SMTP config',
                    message: httpErrorToHuman(err),
                    color: 'red',
                })
            })
            .finally(() => setLoading(false))
    }, [])

    const save = async () => {
        setSaving(true)
        try {
            const { data } = await http.put('/api/admin/mail', {
                mailer,
                host: host.trim(),
                port,
                encryption,
                username: username.trim(),
                password: password || undefined,
                from_address: fromAddress.trim(),
                from_name: fromName.trim(),
            })
            setHasPassword(Boolean(data.data?.has_password))
            setPassword('')
            showNotification({
                message: 'SMTP settings saved.',
                color: 'teal',
            })
        } catch (err: any) {
            showNotification({
                title: 'Save failed',
                message: httpErrorToHuman(err),
                color: 'red',
            })
        } finally {
            setSaving(false)
        }
    }

    const sendTest = async () => {
        if (!testTo.trim()) return
        setTesting(true)
        try {
            await http.post('/api/admin/mail/test', {
                to: testTo.trim(),
                mailer,
                host: host.trim(),
                port,
                encryption,
                username: username.trim(),
                password: password || undefined,
                from_address: fromAddress.trim(),
                from_name: fromName.trim(),
            })
            showNotification({
                title: 'Test email sent',
                message: `Delivered test message to ${testTo.trim()}.`,
                color: 'teal',
            })
        } catch (err: any) {
            showNotification({
                title: 'SMTP test failed',
                message: httpErrorToHuman(err),
                color: 'red',
            })
        } finally {
            setTesting(false)
        }
    }

    if (loading) {
        return (
            <PageContentBlock title='SMTP Mail'>
                <div className='flex justify-center py-20'>
                    <Loader size='sm' />
                </div>
            </PageContentBlock>
        )
    }

    return (
        <PageContentBlock title='SMTP Mail'>
            <div className='space-y-6 max-w-4xl'>
                <div>
                    <h1 className='text-2xl font-semibold text-foreground flex items-center gap-2'>
                        <EnvelopeIcon className='w-6 h-6 text-foreground' />
                        Mail / SMTP Settings
                    </h1>
                    <p className='text-xs text-accent-500 mt-1'>
                        Configure outgoing SMTP credentials for password resets, alerts, and user notifications.
                    </p>
                </div>

                <Card className='space-y-5'>
                    <div>
                        <p className='text-xs font-medium text-accent-500 mb-2'>
                            Quick Provider Presets
                        </p>
                        <div className='flex flex-wrap gap-1.5'>
                            {PRESETS.map(p => (
                                <button
                                    key={p.label}
                                    type='button'
                                    onClick={() => {
                                        setMailer('smtp')
                                        setHost(p.host)
                                        setPort(p.port)
                                        setEncryption(p.encryption)
                                    }}
                                    className='px-2.5 py-1 rounded-md bg-accent-100 hover:bg-accent-200 border border-accent-200 text-xs font-medium text-foreground cursor-pointer transition-colors'
                                >
                                    {p.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className='grid grid-cols-1 md:grid-cols-3 gap-4'>
                        <Select
                            label='Mail Driver'
                            value={mailer}
                            onChange={v => setMailer((v as any) || 'smtp')}
                            data={[
                                { value: 'smtp', label: 'SMTP' },
                                { value: 'sendmail', label: 'Sendmail' },
                                { value: 'log', label: 'Log (Testing)' },
                            ]}
                        />
                        <TextInput
                            label='SMTP Host'
                            placeholder='smtp.gmail.com'
                            value={host}
                            onChange={e => setHost(e.currentTarget.value)}
                            disabled={mailer !== 'smtp'}
                        />
                        <div className='grid grid-cols-2 gap-2'>
                            <NumberInput
                                label='Port'
                                value={port}
                                onChange={v => setPort(Number(v) || 587)}
                                min={1}
                                max={65535}
                                disabled={mailer !== 'smtp'}
                            />
                            <Select
                                label='Encryption'
                                value={encryption}
                                onChange={v => setEncryption((v as any) || 'tls')}
                                disabled={mailer !== 'smtp'}
                                data={[
                                    { value: 'tls', label: 'TLS (STARTTLS)' },
                                    { value: 'ssl', label: 'SSL' },
                                    { value: 'none', label: 'None' },
                                ]}
                            />
                        </div>
                    </div>

                    <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
                        <TextInput
                            label='SMTP Username'
                            placeholder='noreply@example.com'
                            value={username}
                            onChange={e => setUsername(e.currentTarget.value)}
                            disabled={mailer !== 'smtp'}
                        />
                        <PasswordInput
                            label='SMTP Password'
                            placeholder={
                                hasPassword
                                    ? 'Saved (leave blank to keep current)'
                                    : 'Enter SMTP password / app password'
                            }
                            value={password}
                            onChange={e => setPassword(e.currentTarget.value)}
                            disabled={mailer !== 'smtp'}
                        />
                    </div>

                    <div className='grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-accent-200'>
                        <TextInput
                            label='From Email Address'
                            placeholder='noreply@example.com'
                            value={fromAddress}
                            onChange={e => setFromAddress(e.currentTarget.value)}
                        />
                        <TextInput
                            label='From Name'
                            placeholder='My Hosting Company'
                            value={fromName}
                            onChange={e => setFromName(e.currentTarget.value)}
                        />
                    </div>

                    <div className='flex justify-end pt-2'>
                        <Button loading={saving} onClick={save}>
                            Save SMTP Settings
                        </Button>
                    </div>
                </Card>

                <Card className='space-y-3'>
                    <h2 className='text-sm font-semibold text-foreground'>
                        Send Test Email
                    </h2>
                    <p className='text-xs text-accent-500'>
                        Tests the current form values immediately and reports exact SMTP errors if delivery fails.
                    </p>
                    <div className='flex flex-col sm:flex-row gap-2'>
                        <TextInput
                            className='flex-1'
                            placeholder='recipient@example.com'
                            value={testTo}
                            onChange={e => setTestTo(e.currentTarget.value)}
                        />
                        <Button
                            variant='outline'
                            loading={testing}
                            leftIcon={<PaperAirplaneIcon className='w-4 h-4' />}
                            onClick={sendTest}
                        >
                            Send Test Email
                        </Button>
                    </div>
                </Card>
            </div>
        </PageContentBlock>
    )
}
