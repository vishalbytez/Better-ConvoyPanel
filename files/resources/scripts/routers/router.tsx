import { routes as adminRoutes } from '@/routers/AdminDashboardRouter'
import { routes as clientRoutes } from '@/routers/DashboardRouter'
import { lazyLoad } from '@/routers/helpers'
import AuthenticatedRoutes from '@/routers/middleware/AuthenticatedRoutes'
import GuestRoutes from '@/routers/middleware/GuestRoutes'
import { ReactNode, lazy } from 'react'
import {
    Outlet,
    RouteObject,
    createBrowserRouter,
    useLocation,
} from 'react-router-dom'

import RouteErrorBoundary from '@/components/elements/RouteErrorBoundary'
import { NotFound } from '@/components/elements/ScreenBlock'
import AdminSidebar from '@/components/elements/navigation/AdminSidebar'
import ClientSidebar from '@/components/elements/navigation/ClientSidebar'
import ImpersonationBanner from '@/components/elements/navigation/ImpersonationBanner'

import NavigationBarProvider from '@/components/NavigationBarProvider'

export type Route = {
    handle?: Handle
    children?: Route[]
} & Omit<RouteObject, 'handle' | 'children'>

export interface Handle {
    crumb: (data: any) => {
        to: string
        element: ReactNode
    }
}

const RootLayout = () => {
    const { pathname } = useLocation()
    const isAdminArea = pathname === '/admin' || pathname.startsWith('/admin/')
    const isTerminalPage = /^\/servers\/[^/]+\/terminal/.test(pathname)

    if (isTerminalPage) {
        return <Outlet />
    }

    if (isAdminArea) {
        return (
            <div className='min-h-screen flex flex-col bg-accent-100'>
                <ImpersonationBanner />
                <div className='flex-1 flex flex-col lg:flex-row'>
                    <AdminSidebar />
                    <main className='flex-1 min-w-0 flex flex-col'>
                        <Outlet />
                    </main>
                </div>
            </div>
        )
    }

    return (
        <div className='min-h-screen flex flex-col bg-accent-100'>
            <ImpersonationBanner />
            <div className='flex-1 flex flex-col lg:flex-row'>
                <ClientSidebar />
                <main className='flex-1 min-w-0 flex flex-col'>
                    <Outlet />
                </main>
            </div>
        </div>
    )
}

const router = createBrowserRouter([
    {
        path: '/auth',
        errorElement: <RouteErrorBoundary />,
        element: (
            <GuestRoutes>
                <Outlet />
            </GuestRoutes>
        ),
        children: [
            {
                path: 'login',
                element: lazyLoad(
                    lazy(() => import('@/components/auth/LoginContainer'))
                ),
            },
            {
                path: 'password',
                element: lazyLoad(
                    lazy(() => import('@/components/auth/ForgotPasswordContainer'))
                ),
            },
            {
                path: 'invite/:token',
                element: lazyLoad(
                    lazy(() => import('@/components/auth/InviteSetupContainer'))
                ),
            },
            {
                path: 'password/reset/:token',
                element: lazyLoad(
                    lazy(() => import('@/components/auth/ResetPasswordContainer'))
                ),
            },
        ],
    },
    {
        path: '/',
        errorElement: <RouteErrorBoundary />,
        element: (
            <AuthenticatedRoutes>
                <NavigationBarProvider>
                    <RootLayout />
                </NavigationBarProvider>
            </AuthenticatedRoutes>
        ),
        children: [...clientRoutes, ...adminRoutes] as RouteObject[],
    },
    {
        path: '*',
        element: <NotFound full />,
    },
])

export default router
