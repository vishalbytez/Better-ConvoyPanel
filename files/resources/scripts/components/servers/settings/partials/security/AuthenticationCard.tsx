import { SSH_KEYS_CHANGED_EVENT } from '@/components/servers/settings/partials/security/InstalledSshKeysCard'
import { ServerContext } from '@/state/server'
import { useFlashKey } from '@/util/useFlash'
import { password, usKeyboardCharacters } from '@/util/validation'
import { zodResolver } from '@hookform/resolvers/zod'
import { showNotification } from '@mantine/notifications'
import { useEffect, useState } from 'react'
import { FormProvider, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { z } from 'zod'

import getSecurity from '@/api/server/settings/getAuthSettings'
import updateSecurity from '@/api/server/settings/updateAuthSettings'

import Button from '@/components/elements/Button'
import FlashMessageRender from '@/components/elements/FlashMessageRenderer'
import FormCard from '@/components/elements/FormCard'
import SegmentedControl from '@/components/elements/SegmentedControl'
import TextInputForm from '@/components/elements/forms/TextInputForm'
import TextareaForm from '@/components/elements/forms/TextareaForm'

const PRESET_USERS = ['root', 'ubuntu', 'kali', 'debian', 'Administrator']

const AuthenticationCard = () => {
    const { t: tStrings } = useTranslation('strings')
    const uuid = ServerContext.useStoreState(state => state.server.data!.uuid)
    const { clearFlashes, clearAndAddHttpError } = useFlashKey(
        `servers.${uuid}.settings.security.auth`
    )
    const [type, setType] = useState<'password' | 'ssh_keys'>('password')

    const { data } = useSWR(['server:settings:security', uuid], () =>
        getSecurity(uuid)
    )

    const sshKeysSchema = z.object({
        sshKeys: z.string().optional(),
        username: z.string().optional(),
        password: z.string().optional(),
    })

    const passwordSchema = z.object({
        sshKeys: z.string().optional(),
        username: z.string().max(64).optional(),
        password: usKeyboardCharacters(password()),
    })
    const schema = type === 'password' ? passwordSchema : sshKeysSchema

    const form = useForm({
        resolver: zodResolver(schema),
        defaultValues: {
            sshKeys: data?.sshKeys ?? '',
            username: 'root',
            password: '',
        },
    })

    const submit = async (values: z.infer<typeof schema>) => {
        clearFlashes()

        try {
            await updateSecurity(uuid, {
                type,
                username: type === 'password' ? values.username?.trim() : undefined,
                password: type === 'password' ? values.password : undefined,
                sshKeys: type === 'ssh_keys' ? values.sshKeys : undefined,
            })

            window.dispatchEvent(new Event(SSH_KEYS_CHANGED_EVENT))
            showNotification({
                message:
                    type === 'password'
                        ? `Password updated for user "${values.username?.trim() || 'default'}".`
                        : 'SSH keys updated.',
                color: 'teal',
            })

            form.reset({
                sshKeys: values.sshKeys ?? '',
                username: values.username || 'root',
                password: '',
            })
        } catch (e) {
            clearAndAddHttpError(e as Error)
        }
    }

    useEffect(() => {
        form.reset({
            sshKeys: data?.sshKeys ?? '',
            username: form.getValues('username') || 'root',
            password: '',
        })
    }, [data])

    return (
        <FormCard className='w-full'>
            <FormProvider {...form}>
                {/* @ts-ignore */}
                <form onSubmit={form.handleSubmit(submit)}>
                    <FormCard.Body>
                        <FormCard.Title>
                            {tStrings('authentication')}
                        </FormCard.Title>
                        <div className='space-y-4 mt-3'>
                            <FlashMessageRender
                                byKey={`servers.${uuid}.settings.security.auth`}
                            />
                            <SegmentedControl
                                className='!w-full md:!w-auto'
                                disabled={form.formState.isSubmitting}
                                value={type}
                                onChange={val => setType(val as typeof type)}
                                data={[
                                    {
                                        value: 'password',
                                        label: tStrings('password'),
                                    },
                                    {
                                        value: 'ssh_keys',
                                        label: tStrings('ssh_key', {
                                            count: 2,
                                        }),
                                    },
                                ]}
                            />
                            {type === 'password' && (
                                <div className='space-y-3'>
                                    <div>
                                        <TextInputForm
                                            name='username'
                                            label='User'
                                            placeholder='root, ubuntu, Administrator...'
                                        />
                                        <div className='flex flex-wrap gap-1.5 mt-2'>
                                            {PRESET_USERS.map(u => (
                                                <button
                                                    key={u}
                                                    type='button'
                                                    onClick={() =>
                                                        form.setValue('username', u, {
                                                            shouldDirty: true,
                                                        })
                                                    }
                                                    className='px-2 py-0.5 rounded bg-accent-100 hover:bg-accent-200 border border-accent-200 text-xs font-mono text-foreground cursor-pointer transition-colors'
                                                >
                                                    {u}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <TextInputForm
                                        type='password'
                                        name='password'
                                        label='New Password'
                                    />
                                </div>
                            )}
                            {type === 'ssh_keys' && (
                                <TextareaForm name='sshKeys' label='SSH Keys' />
                            )}
                        </div>
                    </FormCard.Body>
                    <FormCard.Footer>
                        <Button
                            loading={form.formState.isSubmitting}
                            type='submit'
                            variant='filled'
                            color='success'
                            size='sm'
                            disabled={!form.formState.isDirty}
                        >
                            {tStrings('save')}
                        </Button>
                    </FormCard.Footer>
                </form>
            </FormProvider>
        </FormCard>
    )
}

export default AuthenticationCard
