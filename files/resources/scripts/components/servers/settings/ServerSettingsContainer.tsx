import ServerContentBlock from '@/components/servers/ServerContentBlock'
import ReinstallServerCard from '@/components/servers/settings/partials/general/ReinstallServerCard'
import ServerInfoCard from '@/components/servers/settings/partials/general/ServerInfoCard'

const ServerSettingsContainer = () => {
    return (
        <ServerContentBlock
            title='Settings'
            showFlashKey='server:settings'
        >
            <div className='mb-6'>
                <h1 className='text-2xl font-semibold text-foreground'>
                    Settings
                </h1>
                <p className='description-small mt-1'>
                    General server details and operating system reinstallation
                </p>
            </div>
            <div className='space-y-8'>
                <ServerInfoCard />
                <ReinstallServerCard />
            </div>
        </ServerContentBlock>
    )
}

export default ServerSettingsContainer
