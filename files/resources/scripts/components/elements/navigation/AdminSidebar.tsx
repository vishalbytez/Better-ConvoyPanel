import { getBranding } from '@/util/branding'
import { bindUrlParams, getInitials } from '@/util/helpers'
import {
    ArrowLeftOnRectangleIcon,
    ArrowUturnLeftIcon,
    ClipboardDocumentListIcon,
    Cog6ToothIcon,
    DocumentTextIcon,
    InboxStackIcon,
    ShieldCheckIcon,
    CommandLineIcon,
    CpuChipIcon,
    EnvelopeIcon,
    GlobeAltIcon,
    HomeIcon,
    KeyIcon,
    MapPinIcon,
    ServerStackIcon,
    UsersIcon,
} from '@heroicons/react/24/outline'
import { Avatar, Burger, LoadingOverlay } from '@mantine/core'
import { ComponentType, useContext, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, useLocation, useMatches } from 'react-router-dom'

import http from '@/api/http'
import { useStoreState } from '@/state'

import Logo from '@/components/elements/Logo'
import ThemeSwitcher from '@/components/elements/ThemeSwitcher'
import { NavigationBarContext } from '@/components/elements/navigation/NavigationBar'

interface SidebarItem {
    name: string
    path: string
    end?: boolean
    icon: ComponentType<{ className?: string }>
}

const PRIMARY_ADMIN_PATHS = new Set([
    '/admin',
    '/admin/locations',
    '/admin/nodes',
    '/admin/servers',
    '/admin/ipam',
    '/admin/users',
    '/admin/coterms',
    '/admin/tasks',
    '/admin/mail',
    '/admin/settings',
    '/admin/tokens',
])

const AdminSidebar = () => {
    const { routes, breadcrumb } = useContext(NavigationBarContext)
    const user = useStoreState(state => state.user.data!)
    const { t: tAuth } = useTranslation('auth')
    const { t: tStrings } = useTranslation('strings')
    const [mobileOpen, setMobileOpen] = useState(false)
    const [isLoggingOut, setIsLoggingOut] = useState(false)
    const location = useLocation()
    const matches = useMatches()

    const primaryItems: SidebarItem[] = [
        { name: tStrings('overview'), path: '/admin', end: true, icon: HomeIcon },
        { name: tStrings('location_other'), path: '/admin/locations', icon: MapPinIcon },
        { name: tStrings('node_other'), path: '/admin/nodes', icon: ServerStackIcon },
        { name: tStrings('server_other'), path: '/admin/servers', icon: CpuChipIcon },
        { name: tStrings('ipam'), path: '/admin/ipam', icon: GlobeAltIcon },
        { name: tStrings('user_other'), path: '/admin/users', icon: UsersIcon },
        { name: 'Coterms', path: '/admin/coterms', icon: CommandLineIcon },
        { name: 'Tasks & Queue', path: '/admin/tasks', icon: ClipboardDocumentListIcon },
        { name: 'Audit Logs', path: '/admin/audit-logs', icon: ShieldCheckIcon },
        { name: 'Email Logs', path: '/admin/email-logs', icon: InboxStackIcon },
        { name: 'Email Templates', path: '/admin/email-templates', icon: DocumentTextIcon },
        { name: 'Mail / SMTP', path: '/admin/mail', icon: EnvelopeIcon },
        { name: tStrings('token_other'), path: '/admin/tokens', icon: KeyIcon },
        { name: 'Settings', path: '/admin/settings', icon: Cog6ToothIcon },
    ]

    const contextualRoutes = routes.filter(
        route => !PRIMARY_ADMIN_PATHS.has(route.path)
    )
    const activeParams = matches[matches.length - 1]?.params ?? {}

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

    const sidebarContent = (
        <div className='flex flex-col h-full bg-background text-foreground'>
            <div className='flex items-center justify-between px-4 h-16 border-b border-accent-200 shrink-0'>
                <Link to='/admin' className='flex items-center gap-3'>
                    <Logo className='w-6 h-6 text-foreground' />
                    <span className='font-semibold text-lg text-foreground'>
                        {getBranding().name}
                    </span>
                </Link>
                <span className='text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded bg-accent-200 border border-accent-200 text-foreground'>
                    Admin
                </span>
            </div>

            <nav className='flex-1 overflow-y-auto px-3 py-4 space-y-6'>
                {contextualRoutes.length > 0 && (
                    <div className='pb-4 border-b border-accent-200'>
                        <p className='px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-accent-400 truncate'>
                            {breadcrumb || 'Details'}
                        </p>
                        <div className='space-y-1'>
                            {contextualRoutes.map(route => (
                                <NavLink
                                    key={route.path}
                                    to={bindUrlParams(route.path, activeParams)}
                                    end={route.end}
                                    className={({ isActive }) => linkClasses(isActive)}
                                >
                                    <span className='w-1.5 h-1.5 rounded-full bg-current opacity-60 shrink-0' />
                                    <span className='truncate'>{route.name}</span>
                                </NavLink>
                            ))}
                        </div>
                    </div>
                )}
                <div>
                    <p className='px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-accent-400'>
                        {tStrings('admin_cp')}
                    </p>
                    <div className='space-y-1'>
                        {primaryItems.map(item => {
                            const Icon = item.icon
                            return (
                                <NavLink
                                    key={item.path}
                                    to={item.path}
                                    end={item.end}
                                    className={({ isActive }) => linkClasses(isActive)}
                                >
                                    <Icon className='w-4 h-4 shrink-0' />
                                    <span className='truncate'>{item.name}</span>
                                </NavLink>
                            )
                        })}
                    </div>
                </div>

            </nav>

            <div className='p-3 border-t border-accent-200 space-y-2 shrink-0'>
                <ThemeSwitcher />

                <Link
                    to='/'
                    className='flex items-center gap-3 px-3 py-2 rounded text-sm font-medium text-accent-500 hover:bg-accent-100 hover:text-foreground transition-colors'
                >
                    <ArrowUturnLeftIcon className='w-4 h-4 shrink-0' />
                    <span>Exit Administration</span>
                </Link>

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

            {/* Mobile header bar */}
            <div className='lg:hidden flex items-center justify-between px-4 py-3 bg-background border-b border-accent-200 sticky top-0 z-[2000]'>
                <Link to='/admin' className='flex items-center gap-2.5'>
                    <Logo className='w-6 h-6 text-foreground' />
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

            {/* Mobile drawer */}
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

            {/* Desktop persistent left sidebar */}
            <aside className='hidden lg:block w-64 shrink-0 border-r border-accent-200 lg:sticky lg:top-0 lg:h-screen'>
                {sidebarContent}
            </aside>
        </>
    )
}

export default AdminSidebar
