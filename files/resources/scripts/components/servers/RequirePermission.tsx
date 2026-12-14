import { ServerContext } from '@/state/server'
import { hasPermission } from '@/util/permissions'
import { LockClosedIcon } from '@heroicons/react/24/outline'
import { ReactNode } from 'react'

import ScreenBlock from '@/components/elements/ScreenBlock'

/** Shows the page only when the current user has the permission on this server. */
const RequirePermission = ({ permission, children }: { permission: string | string[]; children: ReactNode }) => {
    const granted = ServerContext.useStoreState(state => state.server.data?.permissions)

    if (!hasPermission(granted, permission)) {
        return (
            <ScreenBlock
                center
                icon={LockClosedIcon}
                title='No access'
                message="You don't have permission to view this page. Ask the server owner for access."
            />
        )
    }

    return <>{children}</>
}

export default RequirePermission
