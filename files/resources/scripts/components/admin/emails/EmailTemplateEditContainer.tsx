import { httpErrorToHuman } from '@/api/http'
import { ArrowLeftIcon } from '@heroicons/react/24/outline'
import { Switch, Textarea } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { showNotification } from '@mantine/notifications'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import useSWR from 'swr'

import {
    getTemplate,
    previewTemplate,
    resetTemplate,
    testTemplate,
    updateTemplate,
} from '@/api/admin/auditEmail'

import Button from '@/components/elements/Button'
import Card from '@/components/elements/Card'
import PageContentBlock from '@/components/elements/PageContentBlock'
import Spinner from '@/components/elements/Spinner'
import TextInput from '@/components/elements/inputs/TextInput'

const EmailTemplateEditContainer = () => {
    const { key } = useParams<{ key: string }>()
    const { data, mutate } = useSWR(key ? ['admin:notification-template', key] : null, () =>
        getTemplate(key!)
    )

    const [subject, setSubject] = useState('')
    const [body, setBody] = useState('')
    const [enabled, setEnabled] = useState(true)
    const [saving, setSaving] = useState(false)
    const [resetting, setResetting] = useState(false)
    const [testTo, setTestTo] = useState('')
    const [testing, setTesting] = useState(false)
    const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null)
    const [previewError, setPreviewError] = useState<string | null>(null)
    const bodyRef = useRef<HTMLTextAreaElement>(null)
    const lastFocused = useRef<'subject' | 'body'>('body')
    const subjectRef = useRef<HTMLInputElement>(null)

    useEffect(() => {
        if (data) {
            setSubject(data.subject)
            setBody(data.body)
            setEnabled(data.enabled)
        }
    }, [data])

    const [debouncedSubject] = useDebouncedValue(subject, 400)
    const [debouncedBody] = useDebouncedValue(body, 400)

    useEffect(() => {
        if (!key || !debouncedBody || !debouncedSubject) return
        let active = true
        previewTemplate(key, { subject: debouncedSubject, body: debouncedBody })
            .then(res => {
                if (active) {
                    setPreview(res)
                    setPreviewError(null)
                }
            })
            .catch(err => active && setPreviewError(httpErrorToHuman(err)))
        return () => {
            active = false
        }
    }, [key, debouncedSubject, debouncedBody])

    const dirty = !!data && (subject !== data.subject || body !== data.body || enabled !== data.enabled)

    const insertVariable = (name: string) => {
        const token = `{{ ${name} }}`
        const target = lastFocused.current === 'subject' ? subjectRef.current : bodyRef.current
        const value = lastFocused.current === 'subject' ? subject : body
        const setter = lastFocused.current === 'subject' ? setSubject : setBody
        const start = target?.selectionStart ?? value.length
        const end = target?.selectionEnd ?? value.length
        setter(value.slice(0, start) + token + value.slice(end))
        requestAnimationFrame(() => {
            target?.focus()
            target?.setSelectionRange(start + token.length, start + token.length)
        })
    }

    const save = async () => {
        if (!key) return
        setSaving(true)
        try {
            const res = await updateTemplate(key, { subject, body, enabled })
            mutate(res, false)
            showNotification({ message: 'Template saved.', color: 'teal' })
        } catch (err) {
            showNotification({ title: 'Save failed', message: httpErrorToHuman(err), color: 'red' })
        } finally {
            setSaving(false)
        }
    }

    const reset = async () => {
        if (!key || !window.confirm('Reset this template to the default subject and content?')) return
        setResetting(true)
        try {
            const res = await resetTemplate(key)
            mutate(res, false)
            showNotification({ message: 'Template reset to default.', color: 'teal' })
        } catch (err) {
            showNotification({ title: 'Reset failed', message: httpErrorToHuman(err), color: 'red' })
        } finally {
            setResetting(false)
        }
    }

    const sendTest = async () => {
        if (!key || !testTo.trim()) return
        setTesting(true)
        try {
            await testTemplate(key, { to: testTo.trim(), subject, body })
            showNotification({ message: `Test email sent to ${testTo.trim()}.`, color: 'teal' })
        } catch (err) {
            showNotification({ title: 'Test email failed', message: httpErrorToHuman(err), color: 'red' })
        } finally {
            setTesting(false)
        }
    }

    return (
        <PageContentBlock title={data ? `${data.name} Template` : 'Email Template'}>
            <Link
                to='/admin/email-templates'
                className='inline-flex items-center gap-1.5 text-xs text-accent-500 hover:text-foreground mb-4'
            >
                <ArrowLeftIcon className='w-3.5 h-3.5' /> All templates
            </Link>

            {!data ? (
                <Spinner />
            ) : (
                <>
                    <div className='mb-6 flex flex-wrap items-start justify-between gap-4'>
                        <div>
                            <h1 className='text-2xl font-semibold text-foreground'>{data.name}</h1>
                            <p className='description-small mt-1'>{data.description}</p>
                        </div>
                        <div className='flex items-center gap-2'>
                            <Button size='sm' onClick={reset} loading={resetting} disabled={!data.customized}>
                                Reset to default
                            </Button>
                            <Button size='sm' variant='filled' color='success' onClick={save} loading={saving} disabled={!dirty}>
                                Save changes
                            </Button>
                        </div>
                    </div>

                    <div className='grid grid-cols-1 xl:grid-cols-2 gap-6'>
                        <div className='space-y-4'>
                            <Card className='space-y-4'>
                                <div className='flex items-center justify-between'>
                                    <div>
                                        <p className='text-sm font-semibold text-foreground'>Send this email</p>
                                        <p className='text-xs text-accent-500'>
                                            When disabled, users will not receive this email.
                                        </p>
                                    </div>
                                    <Switch checked={enabled} onChange={e => setEnabled(e.currentTarget.checked)} />
                                </div>
                                <TextInput
                                    ref={subjectRef}
                                    label='Subject'
                                    value={subject}
                                    onFocus={() => (lastFocused.current = 'subject')}
                                    onChange={e => setSubject(e.currentTarget.value)}
                                />
                                <Textarea
                                    ref={bodyRef}
                                    label='Content (Markdown)'
                                    value={body}
                                    onFocus={() => (lastFocused.current = 'body')}
                                    onChange={e => setBody(e.currentTarget.value)}
                                    autosize
                                    minRows={16}
                                    styles={{ input: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 13 } }}
                                />
                                <p className='text-xs text-accent-500'>
                                    Use <code># Heading</code>, <code>**bold**</code>, <code>- list item</code> and{' '}
                                    <code>[link text](url)</code>. Each line break is kept.
                                </p>
                            </Card>

                            <Card className='space-y-3'>
                                <p className='text-sm font-semibold text-foreground'>Variables</p>
                                <p className='text-xs text-accent-500'>
                                    Click to insert into the subject or content (wherever your cursor was last).
                                </p>
                                <div className='flex flex-wrap gap-2'>
                                    {data.variables.map(v => (
                                        <button
                                            key={v.name}
                                            type='button'
                                            title={v.label}
                                            onClick={() => insertVariable(v.name)}
                                            className='px-2 py-1 rounded bg-accent-100 hover:bg-accent-200 border border-accent-200 text-xs text-foreground cursor-pointer transition-colors text-left'
                                        >
                                            <span className='font-mono'>{`{{ ${v.name} }}`}</span>
                                            <span className='text-accent-500 ml-1.5'>{v.label}</span>
                                        </button>
                                    ))}
                                </div>
                            </Card>

                            <Card className='space-y-3'>
                                <p className='text-sm font-semibold text-foreground'>Send a test</p>
                                <p className='text-xs text-accent-500'>
                                    Sends the current (unsaved) version with example data.
                                </p>
                                <div className='flex items-end gap-2'>
                                    <TextInput
                                        className='flex-1'
                                        placeholder='you@example.com'
                                        value={testTo}
                                        onChange={e => setTestTo(e.currentTarget.value)}
                                    />
                                    <Button size='sm' onClick={sendTest} loading={testing} disabled={!testTo.trim()}>
                                        Send test
                                    </Button>
                                </div>
                            </Card>
                        </div>

                        <Card className='space-y-3 xl:sticky xl:top-4 self-start'>
                            <div className='flex items-center justify-between'>
                                <p className='text-sm font-semibold text-foreground'>Preview</p>
                                <span className='text-xs text-accent-500'>with example data</span>
                            </div>
                            {previewError ? (
                                <p className='text-sm text-red-500'>{previewError}</p>
                            ) : !preview ? (
                                <Spinner />
                            ) : (
                                <>
                                    <p className='text-xs text-accent-500'>
                                        Subject: <span className='text-foreground font-medium'>{preview.subject}</span>
                                    </p>
                                    <iframe
                                        title='Email preview'
                                        srcDoc={preview.html}
                                        sandbox=''
                                        className='w-full h-[640px] rounded border border-accent-200 bg-white'
                                    />
                                </>
                            )}
                        </Card>
                    </div>
                </>
            )}
        </PageContentBlock>
    )
}

export default EmailTemplateEditContainer
