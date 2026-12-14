import { ChevronRightIcon, DocumentTextIcon } from '@heroicons/react/24/outline'
import { Badge } from '@mantine/core'
import { Link } from 'react-router-dom'
import useSWR from 'swr'

import { getTemplates } from '@/api/admin/auditEmail'

import Card from '@/components/elements/Card'
import PageContentBlock from '@/components/elements/PageContentBlock'
import Spinner from '@/components/elements/Spinner'

const EmailTemplatesContainer = () => {
    const { data } = useSWR('admin:notification-templates', getTemplates)

    return (
        <PageContentBlock title='Email Templates'>
            <div className='mb-6'>
                <h1 className='text-2xl font-semibold text-foreground'>Email Templates</h1>
                <p className='description-small mt-1'>
                    Customize the emails users receive. Every template uses the same layout.
                </p>
            </div>

            {!data ? (
                <Spinner />
            ) : (
                <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
                    {data.map(t => (
                        <Link key={t.key} to={`/admin/email-templates/${t.key}`}>
                            <Card className='!p-4 h-full flex items-start justify-between gap-3 hover:border-accent-400 transition-colors'>
                                <div className='flex items-start gap-3 min-w-0'>
                                    <div className='p-2 rounded border border-accent-200 bg-accent-100 text-accent-600 shrink-0'>
                                        <DocumentTextIcon className='w-4 h-4' />
                                    </div>
                                    <div className='min-w-0'>
                                        <div className='flex items-center gap-2 flex-wrap'>
                                            <p className='text-sm font-semibold text-foreground'>{t.name}</p>
                                            {t.enabled ? (
                                                <Badge size='xs' color='green' variant='light'>Enabled</Badge>
                                            ) : (
                                                <Badge size='xs' color='gray' variant='light'>Disabled</Badge>
                                            )}
                                            {t.customized && (
                                                <Badge size='xs' color='blue' variant='light'>Customized</Badge>
                                            )}
                                        </div>
                                        <p className='text-xs text-accent-500 mt-1'>{t.description}</p>
                                        <p className='text-xs text-accent-400 mt-2 truncate'>
                                            Subject: {t.subject}
                                        </p>
                                        <p className='text-xs text-accent-400 mt-0.5'>
                                            {t.sent_count} sent
                                        </p>
                                    </div>
                                </div>
                                <ChevronRightIcon className='w-4 h-4 text-accent-400 shrink-0 mt-1' />
                            </Card>
                        </Link>
                    ))}
                </div>
            )}
        </PageContentBlock>
    )
}

export default EmailTemplatesContainer
