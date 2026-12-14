import ServerContentBlock from '@/components/servers/ServerContentBlock'
import AuthenticationCard from '@/components/servers/settings/partials/security/AuthenticationCard'
import InstalledSshKeysCard from '@/components/servers/settings/partials/security/InstalledSshKeysCard'
import SshKeyGeneratorCard from '@/components/servers/settings/partials/security/SshKeyGeneratorCard'

const SecurityContainer = () => {
    return (
        <ServerContentBlock title='Security'>
            <div className='mb-6'>
                <h1 className='text-2xl font-semibold text-foreground'>
                    Security
                </h1>
                <p className='description-small mt-1'>
                    Manage user passwords, SSH keys, and generate new key pairs
                </p>
            </div>
            <div className='space-y-6'>
                <InstalledSshKeysCard />
                <AuthenticationCard />
                <SshKeyGeneratorCard />
            </div>
        </ServerContentBlock>
    )
}

export default SecurityContainer
