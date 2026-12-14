import { lazyLoad } from '@/routers/helpers'
import { Route } from '@/routers/router'
import { ServerContext } from '@/state/server'
import { hasPermission } from '@/util/permissions'
import {
    ArrowPathIcon,
    ExclamationCircleIcon,
    NoSymbolIcon,
} from '@heroicons/react/24/outline'
import { lazy, useContext, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, Outlet, useMatches } from 'react-router-dom'

import { httpErrorToHuman } from '@/api/http'
import { getServerOsInfo } from '@/api/server/files'
import { EloquentStatus } from '@/api/server/types'

import ScreenBlock, { ErrorMessage } from '@/components/elements/ScreenBlock'
import Spinner from '@/components/elements/Spinner'
import { NavigationBarContext } from '@/components/elements/navigation/NavigationBar'
import RequirePermission from '@/components/servers/RequirePermission'

export const routes: Route[] = [
    {
        element: (
            <ServerContext.Provider>
                {lazyLoad(lazy(() => import('./ServerRouter')))}
            </ServerContext.Provider>
        ),
        path: '/servers/:id',
        children: [
            {
                index: true,
                element: lazyLoad(
                    lazy(
                        () =>
                            import(
                                '@/components/servers/overview/ServerOverviewContainer'
                            )
                    )
                ),
            },
            {
                path: 'display',
                element: (
                    <RequirePermission permission={'console'}>
                        {lazyLoad(lazy(() => import('@/components/servers/display/ServerDisplayContainer')))}
                    </RequirePermission>
                ),
            },
            {
                path: 'files',
                element: (
                    <RequirePermission permission={'files.read'}>
                        {lazyLoad(lazy(() => import('@/components/servers/files/FileManagerContainer')))}
                    </RequirePermission>
                ),
            },
            {
                path: 'apps',
                element: (
                    <RequirePermission permission={'apps.view'}>
                        {lazyLoad(lazy(() => import('@/components/servers/apps/AppsContainer')))}
                    </RequirePermission>
                ),
            },
            {
                path: 'hardware',
                element: (
                    <RequirePermission permission={'hardware.view'}>
                        {lazyLoad(lazy(() => import('@/components/servers/settings/HardwareContainer')))}
                    </RequirePermission>
                ),
            },
            {
                path: 'network',
                element: (
                    <RequirePermission permission={'network.view'}>
                        {lazyLoad(lazy(() => import('@/components/servers/settings/NetworkContainer')))}
                    </RequirePermission>
                ),
            },
            {
                path: 'security',
                element: (
                    <RequirePermission permission={['security.password', 'security.ssh_keys']}>
                        {lazyLoad(lazy(() => import('@/components/servers/settings/SecurityContainer')))}
                    </RequirePermission>
                ),
            },
            {
                path: 'backups',
                element: (
                    <RequirePermission permission={'backups.view'}>
                        {lazyLoad(lazy(() => import('@/components/servers/backups/BackupsContainer')))}
                    </RequirePermission>
                ),
            },
            {
                path: 'settings',
                element: (
                    <RequirePermission permission={['settings.rename', 'settings.reinstall']}>
                        {lazyLoad(lazy(() => import('@/components/servers/settings/ServerSettingsContainer')))}
                    </RequirePermission>
                ),
            },
            {
                path: 'settings/general',
                element: <Navigate to='../settings' replace />,
            },
            {
                path: 'settings/hardware',
                element: <Navigate to='../hardware' replace />,
            },
            {
                path: 'settings/network',
                element: <Navigate to='../network' replace />,
            },
            {
                path: 'settings/security',
                element: <Navigate to='../security' replace />,
            },
            {
                path: 'schedules',
                element: (
                    <RequirePermission permission='schedules.view'>
                        {lazyLoad(lazy(() => import('@/components/servers/schedules/SchedulesContainer')))}
                    </RequirePermission>
                ),
            },
            {
                path: 'schedules/:scheduleId',
                element: (
                    <RequirePermission permission='schedules.view'>
                        {lazyLoad(lazy(() => import('@/components/servers/schedules/ScheduleEditContainer')))}
                    </RequirePermission>
                ),
            },
            {
                path: 'users',
                element: (
                    <RequirePermission permission='*'>
                        {lazyLoad(lazy(() => import('@/components/servers/users/SubusersContainer')))}
                    </RequirePermission>
                ),
            },
            {
                path: 'activity',
                element: (
                    <RequirePermission permission='activity.view'>
                        {lazyLoad(lazy(() => import('@/components/servers/activity/ActivityContainer')))}
                    </RequirePermission>
                ),
            },
            {
                path: 'terminal',
                element: (
                    <RequirePermission permission={'console'}>
                        {lazyLoad(lazy(() => import('@/components/servers/terminal/ServerTerminalContainer')))}
                    </RequirePermission>
                ),
            },
        ],
    },
]

const ServerRouter = () => {
    const { t: tStrings } = useTranslation('strings')
    const matches = useMatches()
    const id = matches[0].params.id
    const [error, setError] = useState<string>()
    const server = ServerContext.useStoreState(state => state.server.data)
    const getServer = ServerContext.useStoreActions(
        actions => actions.server.getServer
    )
    const clearServerState = ServerContext.useStoreActions(
        actions => actions.clearServerState
    )

    const permissions = server?.permissions

    const visibleRoutes = useMemo(() => {
        const all: { name: string; path: string; end?: boolean; permission?: string | string[] }[] = [
            { name: tStrings('overview'), path: `/servers/${id}`, end: true },
            { name: 'Display', path: `/servers/${id}/display`, permission: 'console' },
            { name: 'Files', path: `/servers/${id}/files`, permission: 'files.read' },
            { name: 'Apps', path: `/servers/${id}/apps`, permission: 'apps.view' },
            { name: 'Hardware', path: `/servers/${id}/hardware`, permission: 'hardware.view' },
            { name: 'Network', path: `/servers/${id}/network`, permission: 'network.view' },
            {
                name: 'Security',
                path: `/servers/${id}/security`,
                permission: ['security.password', 'security.ssh_keys'],
            },
            { name: tStrings('backup_other'), path: `/servers/${id}/backups`, permission: 'backups.view' },
            { name: 'Schedules', path: `/servers/${id}/schedules`, permission: 'schedules.view' },
            { name: 'Users', path: `/servers/${id}/users`, permission: '*' },
            { name: 'Activity', path: `/servers/${id}/activity`, permission: 'activity.view' },
            {
                name: tStrings('setting_other'),
                path: `/servers/${id}/settings`,
                permission: ['settings.rename', 'settings.reinstall'],
            },
        ]

        return all
            .filter(r => !r.permission || hasPermission(permissions ?? [], r.permission))
            .map(({ permission, ...r }) => r)
    }, [id, tStrings, permissions])

    useEffect(() => {
        setError(undefined)

        if (id) {
            getServerOsInfo(id as string)
                .then(info => {
                    try {
                        sessionStorage.setItem(`convoy:osinfo:v2:${id}`, JSON.stringify(info))
                    } catch {}
                })
                .catch(() => {})
        }

        getServer(id as string).catch((error: any) => {
            setError(httpErrorToHuman(error))
        })

        return () => {
            clearServerState()
        }
    }, [id])

    const getScreenBlock = (status: EloquentStatus) => {
        switch (status) {
            case 'suspended':
                return (
                    <ScreenBlock
                        center
                        icon={NoSymbolIcon}
                        message='This server is suspended. Contact your provider or system administrator for help.'
                        title='Suspended'
                    />
                )
            case 'installing':
                return (
                    <ScreenBlock
                        center
                        icon={ArrowPathIcon}
                        message='Your server is being installed. This can take from 1-15 minutes.'
                        title='Installing'
                    />
                )
            case 'deployment_pending':
                return (
                    <ScreenBlock
                        center
                        icon={ArrowPathIcon}
                        message='Your server is queued for deployment. Installation will start automatically shortly.'
                        title='Deployment Pending'
                    />
                )
            case 'restoring_backup':
                return (
                    <ScreenBlock
                        center
                        icon={ArrowPathIcon}
                        message='Your server is being restored from a backup. This can take from 1-15 minutes.'
                        title='Restoring Backup'
                    />
                )
            case 'restoring_snapshot':
                return (
                    <ScreenBlock
                        center
                        icon={ArrowPathIcon}
                        message='Your server is being restored from a snapshot. This can take from 1-15 minutes.'
                        title='Restoring Snapshot'
                    />
                )
            case 'install_failed':
                return (
                    <ScreenBlock
                        center
                        icon={ExclamationCircleIcon}
                        message='Your server failed to install. Please contact your administrator.'
                        title='Install failed'
                    />
                )
            case null:
                return null
            default:
                return (
                    <ScreenBlock
                        center
                        icon={ExclamationCircleIcon}
                        message='Your server is in an unusable state. Please contact your administrator.'
                        title='Unusable'
                    />
                )
        }
    }

    const { setRoutes, setBreadcrumb } = useContext(NavigationBarContext)

    useEffect(() => {
        setRoutes(visibleRoutes)

        return () => setBreadcrumb(null)
    }, [visibleRoutes])

    useEffect(() => {
        setBreadcrumb(server?.name)
    }, [server])

    return (
        <>
            {!server ? (
                error ? (
                    <ErrorMessage message={error} />
                ) : (
                    <Spinner />
                )
            ) : (
                <>
                    {getScreenBlock(server.status)}

                    {typeof server.status !== 'string' ? <Outlet /> : null}
                </>
            )}
        </>
    )
}

export default ServerRouter
