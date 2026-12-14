import http, { httpErrorToHuman } from '@/api/http'
import Card from '@/components/elements/Card'
import Switch from '@/components/elements/inputs/Switch'
import { ExclamationTriangleIcon, ShieldCheckIcon } from '@heroicons/react/24/outline'
import { Button, Loader, PasswordInput, TextInput } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { useEffect, useState } from 'react'

interface RecaptchaData {
    enabled: boolean
    site_key: string
    has_secret_key: boolean
    using_shipped_keys: boolean
}

export default function RecaptchaSettingsCard() {
    const [data, setData] = useState<RecaptchaData | null>(null)
    const [enabled, setEnabled] = useState(false)
    const [siteKey, setSiteKey] = useState('')
    const [secretKey, setSecretKey] = useState('')
    const [saving, setSaving] = useState(false)

    const apply = (d: RecaptchaData) => {
        setData(d)
        setEnabled(d.enabled)
        setSiteKey(d.site_key)
        setSecretKey('')
    }

    useEffect(() => {
        http.get('/api/admin/settings/recaptcha')
            .then(({ data }) => apply(data.data))
            .catch(e => showNotification({ color: 'red', message: httpErrorToHuman(e) }))
    }, [])

    const save = async () => {
        setSaving(true)
        try {
            const { data } = await http.put('/api/admin/settings/recaptcha', {
                enabled,
                site_key: siteKey.trim(),
                secret_key: secretKey.trim() || null,
            })
            apply(data.data)
            ;(window as any).ConvoyRecaptcha = { enabled: data.data.enabled, site_key: data.data.site_key }
            showNotification({ color: 'green', message: 'reCAPTCHA settings saved.' })
        } catch (e) {
            showNotification({ color: 'red', message: httpErrorToHuman(e as any) })
        } finally {
            setSaving(false)
        }
    }

    if (!data) {
        return (
            <Card className='flex justify-center py-10'>
                <Loader size='sm' />
            </Card>
        )
    }

    return (
        <Card className='space-y-4'>
            <div className='flex items-start justify-between gap-4'>
                <div>
                    <h2 className='text-sm font-semibold text-foreground flex items-center gap-2'>
                        <ShieldCheckIcon className='w-4 h-4' />
                        reCAPTCHA
                    </h2>
                    <p className='text-xs text-accent-500 mt-1'>
                        Protect the login and forgot-password screens with Google invisible reCAPTCHA.
                    </p>
                </div>
                <Switch
                    checked={enabled}
                    label={enabled ? 'Enabled' : 'Disabled'}
                    onChange={e => setEnabled(e.currentTarget.checked)}
                />
            </div>

            {data.using_shipped_keys && (
                <div className='flex gap-3 rounded-md border border-yellow-500/40 bg-yellow-500/10 p-3'>
                    <ExclamationTriangleIcon className='w-5 h-5 shrink-0 text-yellow-600 dark:text-yellow-400' />
                    <p className='text-xs text-foreground'>
                        You are currently using reCAPTCHA keys that were shipped with this Panel. For improved
                        security it is recommended to{' '}
                        <a
                            href='https://www.google.com/recaptcha/admin'
                            target='_blank'
                            rel='noreferrer'
                            className='underline font-medium'
                        >
                            generate new invisible reCAPTCHA keys
                        </a>{' '}
                        that tied specifically to your website.
                    </p>
                </div>
            )}

            <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
                <TextInput
                    label='Site Key'
                    placeholder='6Lc...'
                    value={siteKey}
                    onChange={e => setSiteKey(e.currentTarget.value)}
                />
                <PasswordInput
                    label='Secret Key'
                    placeholder={data.has_secret_key ? '•••••••• (saved, leave blank to keep)' : '6Lc...'}
                    value={secretKey}
                    onChange={e => setSecretKey(e.currentTarget.value)}
                />
            </div>
            <p className='text-xs text-accent-500'>
                Create keys at google.com/recaptcha/admin: choose <span className='font-medium'>reCAPTCHA v2 → Invisible reCAPTCHA badge</span> and
                add your panel domain. Used on the login and forgot-password screens.
            </p>

            <div className='flex justify-end pt-1'>
                <Button loading={saving} disabled={!siteKey.trim()} onClick={save}>
                    Save reCAPTCHA Settings
                </Button>
            </div>
        </Card>
    )
}
