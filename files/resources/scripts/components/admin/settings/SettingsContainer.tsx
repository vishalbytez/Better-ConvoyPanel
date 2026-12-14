import http, { httpErrorToHuman } from '@/api/http'
import Card from '@/components/elements/Card'
import PageContentBlock from '@/components/elements/PageContentBlock'
import RecaptchaSettingsCard from '@/components/admin/settings/RecaptchaSettingsCard'
import { ArrowPathIcon, ArrowUpTrayIcon, Cog6ToothIcon } from '@heroicons/react/24/outline'
import { Button, Loader, TextInput } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { useEffect, useRef, useState } from 'react'

interface BrandingData {
    name: string
    logo_url: string
    website_url: string
    is_default_logo: boolean
}

export default function SettingsContainer() {
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [uploading, setUploading] = useState(false)
    const [data, setData] = useState<BrandingData | null>(null)
    const [name, setName] = useState('')
    const [website, setWebsite] = useState('')
    const fileRef = useRef<HTMLInputElement>(null)

    const apply = (d: BrandingData) => {
        setData(d)
        setName(d.name)
        setWebsite(d.website_url)
        // keep the rest of the open app in sync; a reload refreshes every page
        ;(window as any).ConvoyBranding = { name: d.name, logo_url: d.logo_url, website_url: d.website_url }
    }

    useEffect(() => {
        http.get('/api/admin/settings/branding')
            .then(({ data }) => apply(data.data))
            .catch(e => showNotification({ color: 'red', message: httpErrorToHuman(e) }))
            .finally(() => setLoading(false))
    }, [])

    const done = (message: string) => {
        showNotification({ color: 'green', message: `${message} Reloading to apply everywhere…` })
        setTimeout(() => window.location.reload(), 1200)
    }

    const save = async () => {
        setSaving(true)
        try {
            const { data } = await http.put('/api/admin/settings/branding', {
                name: name.trim(),
                website_url: website.trim() || null,
            })
            apply(data.data)
            done('Settings saved.')
        } catch (e) {
            showNotification({ color: 'red', message: httpErrorToHuman(e as any) })
        } finally {
            setSaving(false)
        }
    }

    const upload = async (file: File) => {
        setUploading(true)
        try {
            const form = new FormData()
            form.append('logo', file)
            const { data } = await http.post('/api/admin/settings/branding/logo', form, {
                headers: { 'Content-Type': 'multipart/form-data' },
            })
            apply(data.data)
            done('Logo updated.')
        } catch (e) {
            showNotification({ color: 'red', message: httpErrorToHuman(e as any) })
        } finally {
            setUploading(false)
            if (fileRef.current) fileRef.current.value = ''
        }
    }

    const resetLogo = async () => {
        setUploading(true)
        try {
            const { data } = await http.delete('/api/admin/settings/branding/logo')
            apply(data.data)
            done('Logo reset to default.')
        } catch (e) {
            showNotification({ color: 'red', message: httpErrorToHuman(e as any) })
        } finally {
            setUploading(false)
        }
    }

    if (loading || !data) {
        return (
            <PageContentBlock title='Settings'>
                <div className='flex justify-center py-20'>
                    <Loader size='sm' />
                </div>
            </PageContentBlock>
        )
    }

    return (
        <PageContentBlock title='Settings'>
            <div className='space-y-6 max-w-4xl'>
                <div>
                    <h1 className='text-2xl font-semibold text-foreground flex items-center gap-2'>
                        <Cog6ToothIcon className='w-6 h-6 text-foreground' />
                        Settings
                    </h1>
                    <p className='text-xs text-accent-500 mt-1'>
                        Your company name and logo, shown across the panel, login pages, browser tab and footer, plus reCAPTCHA for the auth screens.
                    </p>
                </div>

                <Card className='space-y-4'>
                    <h2 className='text-sm font-semibold text-foreground'>Logo</h2>
                    <div className='flex flex-col sm:flex-row sm:items-center gap-5'>
                        <div className='h-20 w-20 shrink-0 rounded-lg border border-accent-200 bg-accent-100 grid place-items-center overflow-hidden'>
                            <img src={data.logo_url} alt={data.name} className='max-h-16 max-w-16 object-contain' />
                        </div>
                        <div className='space-y-2'>
                            <div className='flex flex-wrap gap-2'>
                                <Button
                                    loading={uploading}
                                    leftIcon={<ArrowUpTrayIcon className='w-4 h-4' />}
                                    onClick={() => fileRef.current?.click()}
                                >
                                    Upload Logo
                                </Button>
                                {!data.is_default_logo && (
                                    <Button
                                        variant='outline'
                                        disabled={uploading}
                                        leftIcon={<ArrowPathIcon className='w-4 h-4' />}
                                        onClick={resetLogo}
                                    >
                                        Reset to Default
                                    </Button>
                                )}
                            </div>
                            <p className='text-xs text-accent-500'>
                                PNG, JPG, WEBP, SVG, GIF or ICO, up to 2 MB. A square image works best; it is also used as the favicon.
                            </p>
                        </div>
                        <input
                            ref={fileRef}
                            type='file'
                            accept='.png,.jpg,.jpeg,.webp,.svg,.gif,.ico'
                            className='hidden'
                            onChange={e => {
                                const f = e.currentTarget.files?.[0]
                                if (f) upload(f)
                            }}
                        />
                    </div>
                </Card>

                <Card className='space-y-4'>
                    <h2 className='text-sm font-semibold text-foreground'>Company</h2>
                    <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
                        <TextInput
                            label='Panel / Company Name'
                            placeholder='My Hosting Company'
                            maxLength={60}
                            value={name}
                            onChange={e => setName(e.currentTarget.value)}
                        />
                        <TextInput
                            label='Website URL (footer link)'
                            placeholder='https://www.example.com'
                            value={website}
                            onChange={e => setWebsite(e.currentTarget.value)}
                        />
                    </div>
                    <div className='flex justify-end pt-2'>
                        <Button loading={saving} disabled={!name.trim()} onClick={save}>
                            Save Settings
                        </Button>
                    </div>
                </Card>

                <RecaptchaSettingsCard />
            </div>
        </PageContentBlock>
    )
}
