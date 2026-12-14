import ServerContentBlock from '@/components/servers/ServerContentBlock'
import ServerNetworkBlock from '@/components/servers/overview/ServerNetworkBlock'
import FirewallCard from '@/components/servers/settings/partials/network/FirewallCard'
import NameserversCard from '@/components/servers/settings/partials/network/NameserversCard'

const NetworkContainer = () => (
    <ServerContentBlock title='Network'>
        <div className='mb-6'>
            <h1 className='text-2xl font-semibold text-foreground'>
                Network
            </h1>
            <p className='description-small mt-1'>
                Manage IP allocations, internet connectivity, firewall rules, and DNS nameservers
            </p>
        </div>
        <div className='space-y-6'>
            <ServerNetworkBlock />
            <FirewallCard />
            <NameserversCard />
        </div>
    </ServerContentBlock>
)

export default NetworkContainer
