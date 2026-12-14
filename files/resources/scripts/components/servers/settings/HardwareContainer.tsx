import ServerContentBlock from '@/components/servers/ServerContentBlock'
import BootOrderCard from '@/components/servers/settings/partials/hardware/BootOrderCard'
import HardwareDetailsCard from '@/components/servers/settings/partials/hardware/HardwareDetailsCard'
import IsoCard from '@/components/servers/settings/partials/hardware/IsoCard'

const HardwareContainer = () => (
    <ServerContentBlock title='Hardware'>
        <div className='mb-6'>
            <h1 className='text-2xl font-semibold text-foreground'>
                Hardware
            </h1>
            <p className='description-small mt-1'>
                Manage virtual hardware specs, ISO images, and boot order
            </p>
        </div>
        <div className='space-y-8'>
            <HardwareDetailsCard />
            <IsoCard />
            <BootOrderCard />
        </div>
    </ServerContentBlock>
)

export default HardwareContainer
