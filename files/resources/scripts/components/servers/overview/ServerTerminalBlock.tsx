import { ServerContext } from '@/state/server'
import { ArrowTopRightOnSquareIcon } from '@heroicons/react/20/solid'
import {
    CommandLineIcon,
    ComputerDesktopIcon,
} from '@heroicons/react/24/outline'
import { Button } from '@mantine/core'
import { hasPermission } from '@/util/permissions'
import { useTranslation } from 'react-i18next'

import Card from '@/components/elements/Card'

const ServerTerminalBlock = () => {
    const uuid = ServerContext.useStoreState(state => state.server.data!.uuid)
    const { t } = useTranslation('server.overview')
    const { t: tStrings } = useTranslation('strings')

    const permissions = ServerContext.useStoreState(state => state.server.data!.permissions)
    const canConsole = hasPermission(permissions ?? [], 'console')

    // Opens the classic noVNC / xterm.js consoles (served by Coterm)
    const launch = (useXterm: boolean = false, popup: boolean = false) => {
        const url = `/servers/${uuid}/terminal?type=${useXterm ? 'xtermjs' : 'novnc'}`
        if (popup) {
            window.open(url, 'Terminal', 'width=1024,height=700')
        } else {
            window.open(url, '_blank')
        }
    }

    return (
        <Card className='flex flex-col col-span-10 md:col-span-5'>
            <h5 className='h5'>{t('terminal.title')}</h5>
            <p className='description-small mt-1'>
                {t('terminal.description')}
            </p>
            <div className='grid lg:grid-cols-2 mt-6'>
                <div className='flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-accent-200 lg:pr-5 pb-5 lg:py-5'>
                    <div>
                        <div className='flex items-center gap-2'>
                            <ComputerDesktopIcon className='w-4 h-4 text-foreground' />
                            <h6 className='h6'>noVNC</h6>
                        </div>
                        <p className='description-small mt-1'>
                            {t('terminal.novnc_description')}
                        </p>
                    </div>
                    <Button.Group className='mt-6'>
                        <Button
                            disabled={!canConsole}
                            className='grow'
                            variant='outline'
                            onClick={() => launch()}
                        >
                            {tStrings('launch')}
                        </Button>
                        <Button
                            disabled={!canConsole}
                            variant='outline'
                            onClick={() => launch(false, true)}
                        >
                            <ArrowTopRightOnSquareIcon className='w-4 h-4' />
                        </Button>
                    </Button.Group>
                </div>
                <div className='flex flex-col justify-between lg:pl-5 pt-5 lg:py-5'>
                    <div>
                        <div className='flex items-center gap-2'>
                            <CommandLineIcon className='w-4 h-4 text-foreground' />
                            <h6 className='h6'>xTerm.js</h6>
                        </div>
                        <p className='description-small mt-1'>
                            {t('terminal.xtermjs_description')}
                        </p>
                    </div>
                    <Button.Group className='mt-6'>
                        <Button
                            disabled={!canConsole}
                            variant='outline'
                            className='grow'
                            onClick={() => launch(true)}
                        >
                            {tStrings('launch')}
                        </Button>
                        <Button
                            disabled={!canConsole}
                            variant='outline'
                            onClick={() => launch(true, true)}
                        >
                            <ArrowTopRightOnSquareIcon className='w-4 h-4' />
                        </Button>
                    </Button.Group>
                </div>
            </div>
        </Card>
    )
}

export default ServerTerminalBlock
