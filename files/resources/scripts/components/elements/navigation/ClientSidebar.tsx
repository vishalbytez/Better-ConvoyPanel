import { getBranding } from '@/util/branding'
import { bindUrlParams, getInitials } from '@/util/helpers'
import {
    ArchiveBoxIcon,
    ArrowLeftOnRectangleIcon,
    Cog6ToothIcon,
    ComputerDesktopIcon,
    CpuChipIcon,
    FolderOpenIcon,
    GlobeAltIcon,
    HomeIcon,
    LockClosedIcon,
    ServerStackIcon,
    ShieldCheckIcon,
    SquaresPlusIcon,
} from '@heroicons/react/24/outline'
import { Avatar, Burger, LoadingOverlay } from '@mantine/core'
import { useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, useLocation, useMatches } from 'react-router-dom'

import http from '@/api/http'
import { useStoreState } from '@/state'

import Logo from '@/components/elements/Logo'
import ThemeSwitcher from '@/components/elements/ThemeSwitcher'
import { NavigationBarContext } from '@/components/elements/navigation/NavigationBar'

const ClientSidebar = () => {
    const { routes, breadcrumb } = useContext(NavigationBarContext)
    const user = useStoreState(state => state.user.data!)
    const { t: tAuth } = useTranslation('auth')
    const { t: tStrings } = useTranslation('strings')
    const [mobileOpen, setMobileOpen] = useState(false)
    const [isLoggingOut, setIsLoggingOut] = useState(false)
    const location = useLocation()
    const matches = useMatches()

    const activeParams = matches[matches.length - 1]?.params ?? {}
    const serverMatch = location.pathname.match(/^\/servers\/([^/]+)/)
    const serverId = serverMatch ? serverMatch[1] : null
    const isServerRoute = Boolean(serverId)

    useEffect(() => {
        setMobileOpen(false)
    }, [location.pathname])

    useEffect(() => {
        const handleResize = () => {
            if (window.innerWidth >= 1024) {
                setMobileOpen(false)
            }
        }
        window.addEventListener('resize', handleResize)
        return () => window.removeEventListener('resize', handleResize)
    }, [])

    const logout = () => {
        setIsLoggingOut(true)
        http.post('/logout').finally(() => {
            // @ts-expect-error
            window.location = '/'
        })
    }

    const linkClasses = (isActive: boolean) =>
        `flex items-center gap-3 px-3 py-2 rounded text-sm font-medium transition-colors ${
            isActive
                ? 'bg-accent-200 text-foreground font-semibold'
                : 'text-accent-500 hover:bg-accent-100 hover:text-foreground'
        }`

    const getServerIcon = (path: string) => {
        if (path.includes('/display')) return ComputerDesktopIcon
        if (path.includes('/files')) return FolderOpenIcon
        if (path.includes('/apps')) return SquaresPlusIcon
        if (path.includes('/hardware')) return CpuChipIcon
        if (path.includes('/network')) return GlobeAltIcon
        if (path.includes('/security')) return LockClosedIcon
        if (path.includes('/backups')) return ArchiveBoxIcon
        if (path.includes('/settings')) return Cog6ToothIcon
        return HomeIcon
    }

    const sidebarContent = (
        <div className='flex flex-col h-full bg-background text-foreground'>
            <div className='flex items-center justify-between px-4 h-16 border-b border-accent-200 shrink-0'>
                <Link to='/' className='flex items-center gap-3'>
                    <Logo className='w-7 h-7 text-foreground' />
                    <span className='font-semibold text-lg text-foreground'>
                        {getBranding().name}
                    </span>
                </Link>
            </div>

            <nav className='flex-1 overflow-y-auto px-3 py-4 space-y-6'>
                <div>
                    <p className='px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-accent-400'>
                        Dashboard
                    </p>
                    <div className='space-y-1'>
                        <NavLink
                            to='/'
                            end
                            className={({ isActive }) => linkClasses(isActive)}
                        >
                            <ServerStackIcon className='w-4 h-4 shrink-0' />
                            <span>{tStrings('server_other')}</span>
                        </NavLink>
                    </div>
                </div>

                {isServerRoute && routes.length > 0 && (
                    <div className='pt-4 border-t border-accent-200 space-y-4'>
                        <div>
                            <p className='px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-accent-400 truncate'>
                                {breadcrumb || 'Server Menu'}
                            </p>
                            <div className='space-y-1'>
                                {routes.map(route => {
                                    const Icon = getServerIcon(route.path)
                                    return (
                                        <NavLink
                                            key={route.path}
                                            to={bindUrlParams(
                                                route.path,
                                                activeParams
                                            )}
                                            end={route.end}
                                            className={({ isActive }) =>
                                                linkClasses(isActive)
                                            }
                                        >
                                            <Icon className='w-4 h-4 shrink-0' />
                                            <span className='truncate'>
                                                {route.name}
                                            </span>
                                        </NavLink>
                                    )
                                })}
                            </div>
                        </div>

                    </div>
                )}
            </nav>

            <div className='p-3 border-t border-accent-200 space-y-2 shrink-0'>
                <ThemeSwitcher />

                {user.rootAdmin && (
                    <Link
                        to='/admin'
                        className='flex items-center gap-3 px-3 py-2 rounded text-sm font-medium text-accent-500 hover:bg-accent-100 hover:text-foreground transition-colors'
                    >
                        <ShieldCheckIcon className='w-4 h-4 shrink-0' />
                        <span>{tStrings('admin_cp')}</span>
                    </Link>
                )}

                <div className='flex items-center gap-3 px-3 py-2 rounded bg-accent-100 border border-accent-200'>
                    <Avatar color='blue' size='sm' radius='xl'>
                        {getInitials(user.name, ' ', 2)}
                    </Avatar>
                    <div className='min-w-0 flex-1'>
                        <p className='text-xs font-semibold text-foreground truncate'>
                            {user.name}
                        </p>
                        <p className='text-[11px] text-accent-500 truncate'>
                            {user.email}
                        </p>
                    </div>
                </div>

                <button
                    type='button'
                    onClick={logout}
                    className='w-full flex items-center gap-3 px-3 py-2 rounded text-sm font-medium text-error hover:bg-error-lighter transition-colors cursor-pointer bg-transparent'
                >
                    <ArrowLeftOnRectangleIcon className='w-4 h-4 shrink-0' />
                    <span>{tAuth('sign_out')}</span>
                </button>
            </div>
        </div>
    )

    return (
        <>
            <LoadingOverlay visible={isLoggingOut} zIndex={4000} />

            {/* Mobile top bar */}
            <div className='lg:hidden flex items-center justify-between px-4 py-3 bg-background border-b border-accent-200 sticky top-0 z-[2000]'>
                <Link to='/' className='flex items-center gap-2.5 min-w-0'>
                    <Logo className='w-6 h-6 text-foreground shrink-0' />
                    <span className='font-semibold text-base text-foreground'>
                        {getBranding().name}
                    </span>
                    {breadcrumb && (
                        <span className='text-xs text-accent-500 truncate max-w-[160px]'>
                            / {breadcrumb}
                        </span>
                    )}
                </Link>
                <Burger
                    opened={mobileOpen}
                    onClick={() => setMobileOpen(v => !v)}
                    size='sm'
                />
            </div>

            {/* Mobile slide-over drawer */}
            {mobileOpen && (
                <div className='lg:hidden fixed inset-0 z-[3000] flex'>
                    <div
                        className='fixed inset-0 bg-black/50'
                        onClick={() => setMobileOpen(false)}
                    />
                    <aside className='relative w-72 max-w-[85vw] h-full border-r border-accent-200 z-[3001]'>
                        {sidebarContent}
                    </aside>
                </div>
            )}

            {/* Desktop persistent sidebar */}
            <aside className='hidden lg:block w-64 shrink-0 border-r border-accent-200 lg:sticky lg:top-0 lg:h-screen'>
                {sidebarContent}
            </aside>
        </>
    )
}

export default ClientSidebar
