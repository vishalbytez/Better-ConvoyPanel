import http, { httpErrorToHuman } from '@/api/http'
import { ServerOsInfo } from '@/api/server/files'
import ServerContentBlock from '@/components/servers/ServerContentBlock'
import AppIcon, { PackageIcon } from '@/components/servers/apps/AppIcon'
import { ServerContext } from '@/state/server'
import {
    ArrowPathIcon,
    CheckCircleIcon,
    CommandLineIcon,
    CubeIcon,
    ExclamationTriangleIcon,
    MagnifyingGlassIcon,
    PlayIcon,
    TrashIcon,
    XCircleIcon,
} from '@heroicons/react/24/outline'
import { Button, Drawer, Loader, Modal, PasswordInput, TextInput } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

interface AppField {
    key: string
    label: string
    type?: 'text' | 'password'
    placeholder?: string
    default?: string
    required?: boolean
}

interface CatalogApp {
    id: string
    name: string
    category: 'pterodactyl' | 'hosting' | 'trading' | 'rdp' | 'vpn'
    category_label: string
    platforms: ('linux' | 'windows')[]
    compatible: boolean
    description: string
    est_time: string
    fields: AppField[]
    post_install: string
    installed: boolean
}

interface PkgEntry {
    name: string
    version: string
    publisher?: string
    summary: string
    installed: boolean
}

interface ActiveJob {
    job_id: string
    app_id: string
    app_name: string
    post_install: string
    status: 'running' | 'completed' | 'failed'
    exit_code: number | null
    log: string
}

type StoreTab = 'catalog' | 'apt' | 'dnf' | 'snap'

const CATEGORIES = [
    { id: 'all', label: 'All' },
    { id: 'pterodactyl', label: 'Pterodactyl' },
    { id: 'hosting', label: 'Web Hosting' },
    { id: 'trading', label: 'Trading' },
    { id: 'rdp', label: 'Speed RDP' },
    { id: 'vpn', label: 'VPN & DB' },
] as const

export default function AppsContainer() {
    const server = ServerContext.useStoreState(state => state.server.data!)
    const uuid = server.uuid

    const [storeTab, setStoreTab] = useState<StoreTab>('catalog')
    const [loading, setLoading] = useState(true)
    const [osInfo, setOsInfo] = useState<ServerOsInfo | null>(null)
    const [pkgManagers, setPkgManagers] = useState<string[]>([])
    const [apps, setApps] = useState<CatalogApp[]>([])
    const [category, setCategory] = useState<string>('all')
    const [search, setSearch] = useState('')
    const [showAllOs, setShowAllOs] = useState(false)

    // Endless paginated APT / DNF / Snap state
    const [pkgQuery, setPkgQuery] = useState('')
    const [pkgInstalledOnly, setPkgInstalledOnly] = useState(false)
    const [pkgLoading, setPkgLoading] = useState(false)
    const [pkgLoadingMore, setPkgLoadingMore] = useState(false)
    const [pkgList, setPkgList] = useState<PkgEntry[]>([])
    const [pkgPage, setPkgPage] = useState(1)
    const [pkgTotal, setPkgTotal] = useState(0)
    const [pkgHasMore, setPkgHasMore] = useState(false)
    const [snapdMissing, setSnapdMissing] = useState(false)
    const [pkgMessage, setPkgMessage] = useState<string | null>(null)
    const sentinelRef = useRef<HTMLDivElement | null>(null)

    // Pre-install modal
    const [configApp, setConfigApp] = useState<CatalogApp | null>(null)
    const [fieldValues, setFieldValues] = useState<Record<string, string>>({})
    const [starting, setStarting] = useState(false)

    // Live install log drawer
    const [activeJob, setActiveJob] = useState<ActiveJob | null>(null)
    const [drawerOpen, setDrawerOpen] = useState(false)
    const logEndRef = useRef<HTMLDivElement | null>(null)

    const loadCatalog = useCallback(
        async (fresh: boolean = false) => {
            // 1) Fast: catalog + OS info, no commands run inside the VM.
            let detected = false
            try {
                const { data } = await http.get(`/api/client/servers/${uuid}/apps`, {
                    params: { detect: 0 },
                })
                setOsInfo(data.data.os)
                if (Array.isArray(data.data.package_managers)) {
                    setPkgManagers(data.data.package_managers)
                }
                setApps(data.data.apps || [])
                detected = Boolean(data.data.detected) && !fresh
            } catch (err: any) {
                showNotification({
                    title: 'Failed to load apps',
                    message: httpErrorToHuman(err),
                    color: 'red',
                })
                return
            } finally {
                setLoading(false)
            }

            if (detected) return

            // 2) Slower: which apps are installed (runs a check inside the VM, cached server-side).
            try {
                const { data } = await http.get(`/api/client/servers/${uuid}/apps/status`, {
                    params: fresh ? { fresh: 1 } : {},
                })
                const installed = new Set<string>(data.data.installed || [])
                setApps(prev => prev.map(a => ({ ...a, installed: installed.has(a.id) })))
                setPkgManagers(data.data.package_managers || [])
            } catch {
                // Non-fatal: the catalog is already shown.
            }
        },
        [uuid]
    )

    const loadPackages = useCallback(
        async (
            manager: 'apt' | 'dnf' | 'snap',
            q: string,
            installedOnly: boolean,
            page: number,
            append: boolean
        ) => {
            if (append) setPkgLoadingMore(true)
            else {
                setPkgLoading(true)
                setPkgMessage(null)
                setSnapdMissing(false)
            }

            try {
                const { data } = await http.get(
                    `/api/client/servers/${uuid}/apps/packages/search`,
                    {
                        params: {
                            manager,
                            q,
                            installed_only: installedOnly ? 1 : 0,
                            page,
                            per_page: 50,
                        },
                    }
                )
                const d = data.data
                const incoming: PkgEntry[] = d.packages || []
                setPkgList(prev => {
                    if (!append) return incoming
                    const seen = new Set(prev.map(p => p.name))
                    return [...prev, ...incoming.filter(p => !seen.has(p.name))]
                })
                setPkgPage(d.page || page)
                setPkgTotal(d.total || incoming.length)
                setPkgHasMore(Boolean(d.has_more))
                setSnapdMissing(Boolean(d.snapd_missing))
                setPkgMessage(d.message || null)
            } catch (err: any) {
                if (!append) {
                    setPkgMessage(httpErrorToHuman(err))
                    setPkgList([])
                }
                setPkgHasMore(false)
            } finally {
                setPkgLoading(false)
                setPkgLoadingMore(false)
            }
        },
        [uuid]
    )

    useEffect(() => {
        loadCatalog()
    }, [loadCatalog])

    useEffect(() => {
        if (storeTab === 'apt' || storeTab === 'dnf' || storeTab === 'snap') {
            loadPackages(storeTab, pkgQuery, pkgInstalledOnly, 1, false)
        }
    }, [storeTab, pkgInstalledOnly])

    // Infinite scroll IntersectionObserver for endless package pages
    useEffect(() => {
        if (storeTab !== 'apt' && storeTab !== 'dnf' && storeTab !== 'snap') return
        const el = sentinelRef.current
        if (!el) return

        const observer = new IntersectionObserver(
            entries => {
                if (
                    entries[0]?.isIntersecting &&
                    pkgHasMore &&
                    !pkgLoading &&
                    !pkgLoadingMore
                ) {
                    loadPackages(storeTab, pkgQuery, pkgInstalledOnly, pkgPage + 1, true)
                }
            },
            { rootMargin: '250px' }
        )
        observer.observe(el)
        return () => observer.disconnect()
    }, [storeTab, pkgHasMore, pkgLoading, pkgLoadingMore, pkgPage, pkgQuery, pkgInstalledOnly, loadPackages])

    useEffect(() => {
        if (!activeJob || activeJob.status !== 'running') return
        let cancelled = false

        const poll = async () => {
            try {
                const { data } = await http.get(
                    `/api/client/servers/${uuid}/apps/jobs/${activeJob.job_id}`
                )
                if (cancelled) return
                const res = data.data
                setActiveJob(prev =>
                    prev
                        ? {
                              ...prev,
                              status: res.status,
                              exit_code: res.exit_code,
                              log: res.log || prev.log,
                          }
                        : null
                )
                if (res.status === 'completed') {
                    showNotification({
                        message: `${activeJob.app_name} installed.`,
                        color: 'teal',
                    })
                    loadCatalog(true)
                    if (storeTab === 'apt' || storeTab === 'dnf' || storeTab === 'snap') {
                        loadPackages(storeTab, pkgQuery, pkgInstalledOnly, 1, false)
                    }
                } else if (res.status === 'failed') {
                    showNotification({
                        message: `${activeJob.app_name} failed (exit ${res.exit_code ?? 1}).`,
                        color: 'red',
                    })
                }
            } catch {}
        }

        const timer = window.setInterval(poll, 1800)
        return () => {
            cancelled = true
            clearInterval(timer)
        }
    }, [activeJob?.job_id, activeJob?.status, uuid, loadCatalog, storeTab])

    useEffect(() => {
        logEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }, [activeJob?.log])

    const beginInstallClick = (app: CatalogApp) => {
        const defaults: Record<string, string> = {}
        app.fields.forEach(f => {
            defaults[f.key] = f.default || ''
        })
        setFieldValues(defaults)
        setConfigApp(app)
    }

    const launchInstall = async () => {
        if (!configApp) return
        setStarting(true)
        try {
            const { data } = await http.post(
                `/api/client/servers/${uuid}/apps/install`,
                {
                    app_id: configApp.id,
                    params: fieldValues,
                }
            )
            const d = data.data
            setConfigApp(null)
            setActiveJob({
                job_id: d.job_id,
                app_id: d.app_id,
                app_name: d.app_name,
                post_install: d.post_install,
                status: 'running',
                exit_code: null,
                log: `Starting ${d.app_name}...\n`,
            })
            setDrawerOpen(true)
        } catch (err: any) {
            showNotification({ message: httpErrorToHuman(err), color: 'red' })
        } finally {
            setStarting(false)
        }
    }

    const runPkgAction = async (
        manager: 'apt' | 'dnf' | 'snap',
        action: 'install' | 'remove' | 'update' | 'install_snapd',
        pkgName = ''
    ) => {
        try {
            const { data } = await http.post(
                `/api/client/servers/${uuid}/apps/packages/action`,
                { manager, action, package: pkgName || undefined }
            )
            const d = data.data
            setActiveJob({
                job_id: d.job_id,
                app_id: d.app_id,
                app_name: d.app_name,
                post_install: d.post_install,
                status: 'running',
                exit_code: null,
                log: `Running ${d.app_name}...\n`,
            })
            setDrawerOpen(true)
        } catch (err: any) {
            showNotification({ message: httpErrorToHuman(err), color: 'red' })
        }
    }

    const filteredApps = useMemo(() => {
        const q = search.trim().toLowerCase()
        return apps.filter(app => {
            if (!showAllOs && !app.compatible) return false
            if (category !== 'all' && app.category !== category) return false
            if (
                q &&
                !app.name.toLowerCase().includes(q) &&
                !app.description.toLowerCase().includes(q)
            ) {
                return false
            }
            return true
        })
    }, [apps, category, search, showAllOs])

    const isLinux = osInfo?.platform === 'linux'
    const storeTabs = useMemo(() => {
        const list: { id: StoreTab; label: string }[] = [{ id: 'catalog', label: 'Apps' }]
        if (isLinux) {
            if (pkgManagers.includes('apt') || (!pkgManagers.includes('dnf') && pkgManagers.length === 0)) {
                list.push({ id: 'apt', label: 'APT' })
            }
            if (pkgManagers.includes('dnf')) {
                list.push({ id: 'dnf', label: 'DNF / YUM' })
            }
            list.push({ id: 'snap', label: 'Snap' })
        }
        return list
    }, [isLinux, pkgManagers])

    return (
        <ServerContentBlock title='Apps'>
            <div className='space-y-5'>
                {/* Header */}
                <div className='flex flex-wrap items-center justify-between gap-3'>
                    <div className='flex items-center gap-3'>
                        <h1 className='text-2xl font-semibold text-foreground'>Apps</h1>
                        {osInfo && (
                            <span className='text-xs font-mono text-accent-500'>
                                {osInfo.name}
                            </span>
                        )}
                    </div>

                    <div className='flex flex-wrap items-center gap-2'>
                        <div className='inline-flex items-center p-0.5 rounded-md bg-background border border-accent-200'>
                            {storeTabs.map(tab => (
                                <button
                                    key={tab.id}
                                    type='button'
                                    onClick={() => setStoreTab(tab.id)}
                                    className={`h-8 px-3 rounded border-0 text-xs font-medium transition-colors cursor-pointer ${
                                        storeTab === tab.id
                                            ? 'bg-foreground text-background'
                                            : 'bg-transparent text-accent-500 hover:text-foreground'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>

                        {activeJob && (
                            <button
                                type='button'
                                onClick={() => setDrawerOpen(true)}
                                className='inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-accent-200 bg-background hover:bg-accent-100 text-xs font-medium text-foreground cursor-pointer'
                            >
                                <CommandLineIcon className='w-4 h-4' />
                                {activeJob.status === 'running' ? 'Installing…' : 'Log'}
                            </button>
                        )}
                    </div>
                </div>

                {osInfo && !osInfo.guest_agent_running && (
                    <div className='p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400'>
                        <ExclamationTriangleIcon className='w-4 h-4 shrink-0' />
                        <span>{osInfo.error || 'Guest agent offline.'}</span>
                    </div>
                )}

                {/* ==================== TAB 1: CURATED APPS ==================== */}
                {storeTab === 'catalog' && (
                    <>
                        <div className='flex flex-col md:flex-row md:items-center justify-between gap-3'>
                            <div className='flex flex-wrap gap-1.5'>
                                {CATEGORIES.map(cat => {
                                    const active = category === cat.id
                                    return (
                                        <button
                                            key={cat.id}
                                            type='button'
                                            onClick={() => setCategory(cat.id)}
                                            className={`h-8 px-3 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                                                active
                                                    ? 'bg-foreground border-foreground text-background'
                                                    : 'bg-background border-accent-200 text-accent-500 hover:text-foreground hover:bg-accent-100'
                                            }`}
                                        >
                                            {cat.label}
                                        </button>
                                    )
                                })}
                            </div>

                            <div className='flex items-center gap-2'>
                                <button
                                    type='button'
                                    onClick={() => setShowAllOs(s => !s)}
                                    className={`h-8 px-2.5 rounded-md border text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                                        showAllOs
                                            ? 'bg-accent-200 border-foreground text-foreground'
                                            : 'bg-background border-accent-200 text-accent-500 hover:text-foreground'
                                    }`}
                                >
                                    {showAllOs ? 'All OS' : 'Compatible'}
                                </button>
                                <div className='relative w-full md:w-52'>
                                    <MagnifyingGlassIcon className='w-4 h-4 text-accent-400 absolute left-2.5 top-1/2 -translate-y-1/2' />
                                    <input
                                        value={search}
                                        onChange={e => setSearch(e.target.value)}
                                        placeholder='Search…'
                                        className='w-full h-8 bg-background border border-accent-200 rounded-md pl-8 pr-3 text-xs text-foreground placeholder:text-accent-400 focus:outline-none focus:border-foreground'
                                    />
                                </div>
                            </div>
                        </div>

                        {loading ? (
                            <div className='flex justify-center py-20'>
                                <Loader size='sm' />
                            </div>
                        ) : filteredApps.length === 0 ? (
                            <div className='py-14 text-center text-xs text-accent-400 border border-accent-200 rounded-lg bg-background'>
                                No matching applications.
                            </div>
                        ) : (
                            <div className='grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4'>
                                {filteredApps.map(app => (
                                    <div
                                        key={app.id}
                                        className='flex flex-col justify-between p-4 rounded-lg border border-accent-200 bg-background hover:border-foreground transition-colors'
                                    >
                                        <div>
                                            <div className='flex items-center gap-3'>
                                                <AppIcon id={app.id} name={app.name} size={38} />
                                                <div className='min-w-0 flex-1'>
                                                    <div className='flex items-center justify-between gap-2'>
                                                        <h3 className='text-sm font-semibold text-foreground truncate'>
                                                            {app.name}
                                                        </h3>
                                                        {app.installed && (
                                                            <CheckCircleIcon
                                                                className='w-4 h-4 text-emerald-500 shrink-0'
                                                                title='Installed'
                                                            />
                                                        )}
                                                    </div>
                                                    <span className='text-[11px] font-mono text-accent-400 uppercase'>
                                                        {app.platforms.join(' · ')}
                                                    </span>
                                                </div>
                                            </div>
                                            <p className='text-xs text-accent-500 mt-3 leading-relaxed'>
                                                {app.description}
                                            </p>
                                        </div>

                                        <div className='flex items-center justify-between gap-2 mt-4 pt-3 border-t border-accent-200'>
                                            <span className='text-[11px] text-accent-400'>
                                                {app.est_time}
                                            </span>

                                            <button
                                                type='button'
                                                disabled={
                                                    !app.compatible ||
                                                    !osInfo?.guest_agent_running ||
                                                    activeJob?.status === 'running'
                                                }
                                                onClick={() => beginInstallClick(app)}
                                                className='inline-flex items-center gap-1.5 h-8 px-3 rounded-md border-0 bg-foreground hover:opacity-80 disabled:opacity-40 text-background text-xs font-medium transition-colors cursor-pointer'
                                            >
                                                <PlayIcon className='w-3.5 h-3.5' />
                                                {app.installed ? 'Reinstall' : 'Install'}
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </>
                )}

                {/* ==================== ENDLESS APT / DNF / SNAP LIBRARIES ==================== */}
                {(storeTab === 'apt' || storeTab === 'dnf' || storeTab === 'snap') && (
                    <div className='space-y-4'>
                        <form
                            onSubmit={e => {
                                e.preventDefault()
                                loadPackages(storeTab, pkgQuery, pkgInstalledOnly, 1, false)
                            }}
                            className='flex flex-wrap items-center gap-2'
                        >
                            <div className='relative flex-1 min-w-[220px]'>
                                <MagnifyingGlassIcon className='w-4 h-4 text-accent-400 absolute left-2.5 top-1/2 -translate-y-1/2' />
                                <input
                                    value={pkgQuery}
                                    onChange={e => setPkgQuery(e.target.value)}
                                    placeholder={
                                        storeTab === 'apt'
                                            ? 'Search APT packages…'
                                            : storeTab === 'dnf'
                                              ? 'Search RHEL / DNF packages…'
                                              : 'Search Snap packages…'
                                    }
                                    className='w-full h-9 bg-background border border-accent-200 rounded-md pl-9 pr-3 text-xs text-foreground placeholder:text-accent-400 focus:outline-none focus:border-foreground'
                                />
                            </div>

                            <button
                                type='submit'
                                className='h-9 px-4 rounded-md border-0 bg-foreground hover:opacity-80 text-background text-xs font-medium cursor-pointer'
                            >
                                Search
                            </button>

                            <button
                                type='button'
                                onClick={() => setPkgInstalledOnly(v => !v)}
                                className={`h-9 px-3 rounded-md border text-xs font-medium cursor-pointer transition-colors ${
                                    pkgInstalledOnly
                                        ? 'bg-accent-200 border-foreground text-foreground'
                                        : 'bg-background border-accent-200 text-accent-500 hover:text-foreground'
                                }`}
                            >
                                Installed
                            </button>

                            {(storeTab === 'apt' || storeTab === 'dnf') && (
                                <button
                                    type='button'
                                    disabled={activeJob?.status === 'running'}
                                    onClick={() => runPkgAction(storeTab, 'update')}
                                    className='inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-accent-200 bg-background hover:bg-accent-100 text-xs font-medium text-foreground cursor-pointer disabled:opacity-40'
                                >
                                    <ArrowPathIcon className='w-3.5 h-3.5' />
                                    Update Cache
                                </button>
                            )}
                        </form>

                        {pkgList.length > 0 && (
                            <p className='text-xs text-accent-500'>
                                Showing {pkgList.length.toLocaleString()}
                                {pkgTotal > pkgList.length
                                    ? ` of ${pkgTotal.toLocaleString()} packages`
                                    : ' packages'}
                            </p>
                        )}

                        {snapdMissing && storeTab === 'snap' ? (
                            <div className='p-6 rounded-lg border border-accent-200 bg-background text-center space-y-3'>
                                <CubeIcon className='w-7 h-7 text-accent-400 mx-auto' />
                                <p className='text-sm text-foreground font-medium'>
                                    snapd is not installed
                                </p>
                                <button
                                    type='button'
                                    disabled={activeJob?.status === 'running'}
                                    onClick={() => runPkgAction('snap', 'install_snapd')}
                                    className='h-9 px-4 rounded-md border-0 bg-foreground hover:opacity-80 text-background text-xs font-medium cursor-pointer'
                                >
                                    Install snapd
                                </button>
                            </div>
                        ) : pkgLoading ? (
                            <div className='flex justify-center py-16'>
                                <Loader size='sm' />
                            </div>
                        ) : pkgMessage && pkgList.length === 0 ? (
                            <div className='p-6 rounded-lg border border-accent-200 bg-background text-center text-xs text-accent-500'>
                                {pkgMessage}
                            </div>
                        ) : pkgList.length === 0 ? (
                            <div className='p-12 rounded-lg border border-accent-200 bg-background text-center text-xs text-accent-400'>
                                No packages found.
                            </div>
                        ) : (
                            <>
                                <div className='rounded-lg border border-accent-200 bg-background overflow-hidden'>
                                    <div className='divide-y divide-accent-200'>
                                        {pkgList.map(pkg => (
                                            <div
                                                key={pkg.name}
                                                className='flex items-center justify-between gap-3 px-4 py-3 hover:bg-accent-100/60 transition-colors'
                                            >
                                                <div className='flex items-center gap-3 min-w-0'>
                                                    <PackageIcon
                                                        name={pkg.name}
                                                        manager={storeTab}
                                                    />
                                                    <div className='min-w-0'>
                                                        <div className='flex items-center gap-2'>
                                                            <span className='text-xs font-mono font-semibold text-foreground truncate'>
                                                                {pkg.name}
                                                            </span>
                                                            {pkg.version && (
                                                                <span className='text-[11px] font-mono text-accent-400 truncate max-w-[140px]'>
                                                                    {pkg.version}
                                                                </span>
                                                            )}
                                                            {pkg.installed && (
                                                                <CheckCircleIcon
                                                                    className='w-3.5 h-3.5 text-emerald-500 shrink-0'
                                                                    title='Installed'
                                                                />
                                                            )}
                                                        </div>
                                                        <p className='text-xs text-accent-500 truncate mt-0.5'>
                                                            {pkg.summary}
                                                        </p>
                                                    </div>
                                                </div>

                                                <div className='shrink-0'>
                                                    {pkg.installed ? (
                                                        <button
                                                            type='button'
                                                            disabled={activeJob?.status === 'running'}
                                                            onClick={() => runPkgAction(storeTab, 'remove', pkg.name)}
                                                            className='inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-rose-500/30 bg-transparent hover:bg-rose-500/10 text-rose-500 text-xs font-medium cursor-pointer disabled:opacity-40'
                                                        >
                                                            <TrashIcon className='w-3.5 h-3.5' />
                                                            Remove
                                                        </button>
                                                    ) : (
                                                        <button
                                                            type='button'
                                                            disabled={activeJob?.status === 'running'}
                                                            onClick={() => runPkgAction(storeTab, 'install', pkg.name)}
                                                            className='inline-flex items-center gap-1 h-7 px-3 rounded-md border-0 bg-foreground hover:opacity-80 text-background text-xs font-medium cursor-pointer disabled:opacity-40'
                                                        >
                                                            <PlayIcon className='w-3.5 h-3.5' />
                                                            Install
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* Infinite Scroll Sentinel + Manual Load More */}
                                <div ref={sentinelRef} className='py-4 flex justify-center'>
                                    {pkgLoadingMore ? (
                                        <Loader size='xs' />
                                    ) : pkgHasMore ? (
                                        <button
                                            type='button'
                                            onClick={() =>
                                                loadPackages(
                                                    storeTab,
                                                    pkgQuery,
                                                    pkgInstalledOnly,
                                                    pkgPage + 1,
                                                    true
                                                )
                                            }
                                            className='h-8 px-4 rounded-md border border-accent-200 bg-background hover:bg-accent-100 text-xs font-medium text-foreground cursor-pointer'
                                        >
                                            Load more packages
                                        </button>
                                    ) : null}
                                </div>
                            </>
                        )}
                    </div>
                )}
            </div>

            {/* Pre-Install Modal */}
            <Modal
                opened={configApp !== null}
                onClose={() => setConfigApp(null)}
                title={
                    configApp ? (
                        <div className='flex items-center gap-2.5'>
                            <AppIcon id={configApp.id} name={configApp.name} size={28} />
                            <span>{configApp.name}</span>
                        </div>
                    ) : (
                        ''
                    )
                }
                centered
            >
                {configApp && (
                    <div className='space-y-4'>
                        <p className='text-xs text-accent-500'>{configApp.description}</p>

                        {configApp.fields.length > 0 && (
                            <div className='space-y-3'>
                                {configApp.fields.map(f =>
                                    f.type === 'password' ? (
                                        <PasswordInput
                                            key={f.key}
                                            label={f.label}
                                            required={f.required}
                                            placeholder={f.placeholder}
                                            value={fieldValues[f.key] || ''}
                                            onChange={e =>
                                                setFieldValues(prev => ({
                                                    ...prev,
                                                    [f.key]: e.currentTarget.value,
                                                }))
                                            }
                                        />
                                    ) : (
                                        <TextInput
                                            key={f.key}
                                            label={f.label}
                                            required={f.required}
                                            placeholder={f.placeholder}
                                            value={fieldValues[f.key] || ''}
                                            onChange={e =>
                                                setFieldValues(prev => ({
                                                    ...prev,
                                                    [f.key]: e.currentTarget.value,
                                                }))
                                            }
                                        />
                                    )
                                )}
                            </div>
                        )}

                        <div className='flex justify-end gap-2 pt-2'>
                            <Button variant='subtle' onClick={() => setConfigApp(null)}>
                                Cancel
                            </Button>
                            <Button loading={starting} onClick={launchInstall}>
                                Install
                            </Button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* Live Install Log Drawer */}
            <Drawer
                opened={drawerOpen && activeJob !== null}
                onClose={() => setDrawerOpen(false)}
                position='right'
                size='lg'
                title={
                    activeJob && (
                        <div className='flex items-center gap-2'>
                            {activeJob.status === 'running' ? (
                                <Loader size='xs' />
                            ) : activeJob.status === 'completed' ? (
                                <CheckCircleIcon className='w-5 h-5 text-emerald-500' />
                            ) : (
                                <XCircleIcon className='w-5 h-5 text-rose-500' />
                            )}
                            <span className='font-semibold text-sm text-foreground'>
                                {activeJob.app_name}
                            </span>
                        </div>
                    )
                }
            >
                {activeJob && (
                    <div className='flex flex-col h-[calc(100vh-6rem)] space-y-3'>
                        {activeJob.status === 'completed' && (
                            <div className='p-3 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-500'>
                                {activeJob.post_install}
                            </div>
                        )}
                        <div className='flex-1 min-h-0 overflow-y-auto rounded-md bg-[#09090b] border border-accent-200 p-3 font-mono text-xs text-zinc-200 whitespace-pre-wrap break-words'>
                            {activeJob.log || 'Waiting for output…'}
                            <div ref={logEndRef} />
                        </div>
                    </div>
                )}
            </Drawer>
        </ServerContentBlock>
    )
}
