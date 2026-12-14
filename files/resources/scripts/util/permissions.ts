import { ServerContext } from '@/state/server'

/** True when the current user may do `permission` (any of, when an array) on the open server. */
export const hasPermission = (granted: string[] | undefined, permission: string | string[]) => {
    if (!granted) return false
    if (granted.includes('*')) return true
    return (Array.isArray(permission) ? permission : [permission]).some(p => granted.includes(p))
}

export const usePermission = (permission: string | string[]) => {
    const granted = ServerContext.useStoreState(state => state.server.data?.permissions)
    return hasPermission(granted, permission)
}

export const useIsServerOwner = () => {
    const permissions = ServerContext.useStoreState(state => state.server.data?.permissions)
    return Boolean(permissions?.includes('*'))
}
