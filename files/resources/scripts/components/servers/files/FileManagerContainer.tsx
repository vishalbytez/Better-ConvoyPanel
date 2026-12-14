import {
    createFileOrDir,
    deleteFiles,
    DirectoryListing,
    FileEntry,
    getDownloadUrl,
    getServerOsInfo,
    listFiles,
    readFileContent,
    renameFileOrDir,
    ServerOsInfo,
    uploadFileChunked,
    writeFileContent,
} from '@/api/server/files'
import { httpErrorToHuman } from '@/api/http'
import { getLanguageForFile } from '@/components/servers/files/languageSupport'
import { useStoreState } from '@/state'
import { ServerContext } from '@/state/server'
import { openSearchPanel } from '@codemirror/search'
import { oneDark } from '@codemirror/theme-one-dark'
import { EditorView, keymap } from '@codemirror/view'
import {
    ArrowDownTrayIcon,
    ArrowLeftIcon,
    ArrowPathIcon,
    ArrowUpTrayIcon,
    Bars3Icon,
    ChevronRightIcon,
    DocumentIcon,
    DocumentPlusIcon,
    ExclamationTriangleIcon,
    FolderIcon,
    FolderOpenIcon,
    FolderPlusIcon,
    MagnifyingGlassIcon,
    PencilSquareIcon,
    Squares2X2Icon,
    TrashIcon,
    XMarkIcon,
} from '@heroicons/react/24/outline'
import { Button, Checkbox, Loader, Modal, TextInput } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import CodeMirror, { ReactCodeMirrorRef } from '@uiw/react-codemirror'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

interface OpenTab {
    path: string
    name: string
    content: string
    savedContent: string
    size: number
    isBinary: boolean
    tooLarge: boolean
    isChunked?: boolean
    chunkOffset?: number
    chunkLength?: number
    hasMore?: boolean
    saving: boolean
    loading: boolean
}

type ViewMode = 'list' | 'grid'
type SortField = 'name' | 'size' | 'modified'
type SortDir = 'asc' | 'desc'

function formatBytes(bytes: number): string {
    if (bytes === 0) return '0 B'
    const units = ['B', 'KB', 'MB', 'GB']
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
    return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

function formatDate(iso: string | null): string {
    if (!iso) return '—'
    const d = new Date(iso)
    if (isNaN(d.getTime())) return '—'
    return d.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    })
}

function joinPath(dir: string, name: string, platform: 'linux' | 'windows'): string {
    if (platform === 'windows') {
        if (dir === '/' || dir === '') return name
        const clean = dir.endsWith('\\') ? dir : `${dir}\\`
        return `${clean}${name}`
    }
    if (dir === '/') return `/${name}`
    return `${dir.replace(/\/+$/, '')}/${name}`
}

export default function FileManagerContainer() {
    const server = ServerContext.useStoreState(state => state.server.data!)
    const uuid = server.uuid
    const theme = useStoreState(state => state.settings.data?.theme)

    const cmRef = useRef<ReactCodeMirrorRef>(null)
    const uploadInputRef = useRef<HTMLInputElement>(null)

    const [osInfo, setOsInfo] = useState<ServerOsInfo | null>(null)
    const [listing, setListing] = useState<DirectoryListing | null>(null)
    const [currentPath, setCurrentPath] = useState<string>('')
    const [pathInput, setPathInput] = useState<string>('')
    const [editingPath, setEditingPath] = useState<boolean>(false)
    const [dirFilter, setDirFilter] = useState<string>('')
    const [dirLoading, setDirLoading] = useState<boolean>(true)
    const [dirError, setDirError] = useState<string | null>(null)

    const [viewMode, setViewMode] = useState<ViewMode>(() => {
        try {
            return localStorage.getItem('convoy:fm_view') === 'grid' ? 'grid' : 'list'
        } catch {
            return 'list'
        }
    })
    const [sortField, setSortField] = useState<SortField>('name')
    const [sortDir, setSortDir] = useState<SortDir>('asc')
    const [dragOver, setDragOver] = useState<boolean>(false)

    const [tabs, setTabs] = useState<OpenTab[]>([])
    // activePath === null means main area displays the full-width File Browser (List/Grid)
    const [activePath, setActivePath] = useState<string | null>(null)
    const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
    const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 })
    const [wordWrap, setWordWrap] = useState<boolean>(false)
    const [editorFontSize, setEditorFontSize] = useState<number>(13)
    const [uploading, setUploading] = useState<boolean>(false)
    const [uploadProgress, setUploadProgress] = useState<{ name: string; loaded: number; total: number } | null>(null)
    const uploadAbortRef = useRef<AbortController | null>(null)

    const [createModal, setCreateModal] = useState<'file' | 'directory' | null>(null)
    const [createName, setCreateName] = useState('')
    const [renameTarget, setRenameTarget] = useState<FileEntry | null>(null)
    const [renameName, setRenameName] = useState('')
    const [deleteConfirmPaths, setDeleteConfirmPaths] = useState<string[] | null>(null)
    const [modalBusy, setModalBusy] = useState(false)

    useEffect(() => {
        document.title = `Files | ${server.name}`
    }, [server.name])

    const changeViewMode = (m: ViewMode) => {
        setViewMode(m)
        try {
            localStorage.setItem('convoy:fm_view', m)
        } catch {}
    }

    const toggleSort = (field: SortField) => {
        if (sortField === field) {
            setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
        } else {
            setSortField(field)
            setSortDir('asc')
        }
    }

    const activeTab = useMemo(
        () => tabs.find(t => t.path === activePath) || null,
        [tabs, activePath]
    )

    const loadDirectory = useCallback(
        async (targetPath?: string) => {
            setDirLoading(true)
            setDirError(null)
            setSelectedPaths(new Set())
            try {
                const res = await listFiles(uuid, targetPath)
                setListing(res)
                setCurrentPath(res.path)
                setPathInput(res.path)
            } catch (err: any) {
                setDirError(httpErrorToHuman(err))
            } finally {
                setDirLoading(false)
            }
        },
        [uuid]
    )

    useEffect(() => {
        let mounted = true
        setDirLoading(true)
        getServerOsInfo(uuid)
            .then(info => {
                if (!mounted) return
                setOsInfo(info)
                if (!info.guest_agent_running) {
                    setDirLoading(false)
                    setDirError(info.error || 'Guest agent is not running inside this VM.')
                    return
                }
                loadDirectory(info.default_path)
            })
            .catch(err => {
                if (!mounted) return
                setDirLoading(false)
                setDirError(httpErrorToHuman(err))
            })
        return () => {
            mounted = false
        }
    }, [uuid, loadDirectory])

    const openFileInTab = useCallback(
        async (entry: { path: string; name: string }) => {
            const existing = tabs.find(t => t.path === entry.path)
            if (existing) {
                setActivePath(entry.path)
                return
            }

            const placeholder: OpenTab = {
                path: entry.path,
                name: entry.name,
                content: '',
                savedContent: '',
                size: 0,
                isBinary: false,
                tooLarge: false,
                saving: false,
                loading: true,
            }
            setTabs(prev => [...prev, placeholder])
            setActivePath(entry.path)

            try {
                const data = await readFileContent(uuid, entry.path)
                setTabs(prev =>
                    prev.map(t =>
                        t.path === entry.path
                            ? {
                                  ...t,
                                  loading: false,
                                  size: data.size,
                                  isBinary: data.is_binary,
                                  tooLarge: data.too_large,
                                  isChunked: data.is_chunked,
                                  chunkOffset: data.chunk_offset ?? 0,
                                  chunkLength: data.chunk_length ?? 0,
                                  hasMore: data.has_more ?? false,
                                  content: data.content ?? '',
                                  savedContent: data.content ?? '',
                              }
                            : t
                    )
                )
            } catch (err: any) {
                showNotification({
                    title: `Failed to open ${entry.name}`,
                    message: httpErrorToHuman(err),
                    color: 'red',
                })
                setTabs(prev => prev.filter(t => t.path !== entry.path))
                setActivePath(null)
            }
        },
        [tabs, uuid]
    )

    const saveTab = useCallback(
        async (targetPath: string) => {
            const tab = tabs.find(t => t.path === targetPath)
            if (!tab || tab.isBinary || tab.tooLarge || tab.loading || tab.saving) return

            setTabs(prev =>
                prev.map(t => (t.path === targetPath ? { ...t, saving: true } : t))
            )
            try {
                await writeFileContent(uuid, tab.path, tab.content)
                setTabs(prev =>
                    prev.map(t =>
                        t.path === targetPath
                            ? {
                                  ...t,
                                  saving: false,
                                  savedContent: t.content,
                                  size: new Blob([t.content]).size,
                              }
                            : t
                    )
                )
                showNotification({ message: `Saved ${tab.name}`, color: 'teal' })
                loadDirectory(currentPath)
            } catch (err: any) {
                setTabs(prev =>
                    prev.map(t => (t.path === targetPath ? { ...t, saving: false } : t))
                )
                showNotification({
                    title: 'Save failed',
                    message: httpErrorToHuman(err),
                    color: 'red',
                })
            }
        },
        [tabs, uuid, currentPath, loadDirectory]
    )

    const saveActiveRef = useRef<() => void>(() => {})
    saveActiveRef.current = () => {
        if (activePath) saveTab(activePath)
    }

    const closeTab = (path: string) => {
        const tab = tabs.find(t => t.path === path)
        if (tab && tab.content !== tab.savedContent) {
            if (!window.confirm(`Discard unsaved changes to ${tab.name}?`)) return
        }
        setTabs(prev => {
            const next = prev.filter(t => t.path !== path)
            if (activePath === path) {
                setActivePath(next.length > 0 ? next[next.length - 1].path : null)
            }
            return next
        })
    }

    const handleCreateSubmit = async () => {
        if (!createModal || !createName.trim() || !listing) return
        setModalBusy(true)
        try {
            const fullPath = joinPath(currentPath, createName.trim(), listing.platform)
            await createFileOrDir(uuid, fullPath, createModal)
            const wasFile = createModal === 'file'
            const createdName = createName.trim()
            setCreateModal(null)
            setCreateName('')
            await loadDirectory(currentPath)
            if (wasFile) openFileInTab({ path: fullPath, name: createdName })
        } catch (err: any) {
            showNotification({
                title: 'Create failed',
                message: httpErrorToHuman(err),
                color: 'red',
            })
        } finally {
            setModalBusy(false)
        }
    }

    const handleRenameSubmit = async () => {
        if (!renameTarget || !renameName.trim() || !listing) return
        setModalBusy(true)
        try {
            const nextPath = joinPath(currentPath, renameName.trim(), listing.platform)
            await renameFileOrDir(uuid, renameTarget.path, nextPath)
            setTabs(prev =>
                prev.map(t =>
                    t.path === renameTarget.path
                        ? { ...t, path: nextPath, name: renameName.trim() }
                        : t
                )
            )
            if (activePath === renameTarget.path) setActivePath(nextPath)
            setRenameTarget(null)
            setRenameName('')
            await loadDirectory(currentPath)
        } catch (err: any) {
            showNotification({
                title: 'Rename failed',
                message: httpErrorToHuman(err),
                color: 'red',
            })
        } finally {
            setModalBusy(false)
        }
    }

    const handleDeleteConfirm = async () => {
        if (!deleteConfirmPaths || deleteConfirmPaths.length === 0) return
        setModalBusy(true)
        try {
            await deleteFiles(uuid, deleteConfirmPaths)
            setTabs(prev => prev.filter(t => !deleteConfirmPaths.includes(t.path)))
            if (activePath && deleteConfirmPaths.includes(activePath)) setActivePath(null)
            setDeleteConfirmPaths(null)
            await loadDirectory(currentPath)
        } catch (err: any) {
            showNotification({
                title: 'Delete failed',
                message: httpErrorToHuman(err),
                color: 'red',
            })
        } finally {
            setModalBusy(false)
        }
    }

    const loadFileChunkOffset = async (path: string, nextOffset: number) => {
        setTabs(prev => prev.map(t => (t.path === path ? { ...t, loading: true } : t)))
        try {
            const data = await readFileContent(uuid, path, Math.max(0, nextOffset), 262144)
            setTabs(prev =>
                prev.map(t =>
                    t.path === path
                        ? {
                              ...t,
                              loading: false,
                              size: data.size,
                              isBinary: data.is_binary,
                              isChunked: true,
                              chunkOffset: data.chunk_offset ?? 0,
                              chunkLength: data.chunk_length ?? 0,
                              hasMore: data.has_more ?? false,
                              content: data.content ?? '',
                              savedContent: data.content ?? '',
                          }
                        : t
                )
            )
        } catch (err: any) {
            setTabs(prev => prev.map(t => (t.path === path ? { ...t, loading: false } : t)))
            showNotification({ title: 'Chunk load failed', message: httpErrorToHuman(err), color: 'red' })
        }
    }

    const handleUploadFiles = async (files: FileList | null) => {
        if (!files || files.length === 0 || !currentPath || (listing?.platform === 'windows' && currentPath === '/')) {
            return
        }
        setUploading(true)
        const ac = new AbortController()
        uploadAbortRef.current = ac
        try {
            const list = Array.from(files)
            for (const f of list) {
                setUploadProgress({ name: f.name, loaded: 0, total: f.size })
                await uploadFileChunked(
                    uuid,
                    currentPath,
                    f,
                    (loaded, total) => setUploadProgress({ name: f.name, loaded, total }),
                    ac.signal
                )
            }
            showNotification({ message: `Uploaded ${list.length} file(s)`, color: 'teal' })
            await loadDirectory(currentPath)
        } catch (err: any) {
            if (err?.message !== 'Upload cancelled') {
                showNotification({
                    title: 'Upload failed',
                    message: httpErrorToHuman(err),
                    color: 'red',
                })
            }
        } finally {
            setUploading(false)
            setUploadProgress(null)
            uploadAbortRef.current = null
            if (uploadInputRef.current) uploadInputRef.current.value = ''
        }
    }

    const sortedEntries = useMemo(() => {
        if (!listing) return []
        const q = dirFilter.trim().toLowerCase()
        const filtered = q
            ? listing.entries.filter(e => e.name.toLowerCase().includes(q))
            : [...listing.entries]

        filtered.sort((a, b) => {
            if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1
            let cmp = 0
            if (sortField === 'name') {
                cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
            } else if (sortField === 'size') {
                cmp = a.size - b.size
            } else if (sortField === 'modified') {
                cmp = (a.modified || '').localeCompare(b.modified || '')
            }
            return sortDir === 'asc' ? cmp : -cmp
        })
        return filtered
    }, [listing, dirFilter, sortField, sortDir])

    const subDirectories = useMemo(
        () => (listing ? listing.entries.filter(e => e.is_dir) : []),
        [listing]
    )

    const selectableEntries = useMemo(
        () => sortedEntries.filter(e => e.permissions !== 'DRIVE'),
        [sortedEntries]
    )
    const allSelected =
        selectableEntries.length > 0 &&
        selectableEntries.every(e => selectedPaths.has(e.path))

    const toggleSelectAll = () => {
        if (allSelected) {
            setSelectedPaths(new Set())
        } else {
            setSelectedPaths(new Set(selectableEntries.map(e => e.path)))
        }
    }

    const breadcrumbs = useMemo(() => {
        if (!listing) return []
        if (listing.platform === 'windows') {
            if (currentPath === '/' || !currentPath) return [{ label: 'Drives', path: '/' }]
            const clean = currentPath.replace(/\//g, '\\')
            const parts = clean.split('\\').filter(Boolean)
            const out: { label: string; path: string }[] = [{ label: 'Drives', path: '/' }]
            let acc = ''
            parts.forEach((seg, idx) => {
                acc = idx === 0 ? `${seg}\\` : `${acc}${acc.endsWith('\\') ? '' : '\\'}${seg}`
                out.push({ label: idx === 0 ? `${seg}\\` : seg, path: acc })
            })
            return out
        }
        const parts = currentPath.split('/').filter(Boolean)
        const out: { label: string; path: string }[] = [{ label: '/', path: '/' }]
        let acc = ''
        for (const seg of parts) {
            acc += `/${seg}`
            out.push({ label: seg, path: acc })
        }
        return out
    }, [listing, currentPath])

    const quickPlaces = useMemo(() => {
        if (osInfo?.platform === 'windows') {
            return [
                { label: 'Drives', path: '/' },
                { label: 'C:\\', path: 'C:\\' },
                { label: 'Users', path: 'C:\\Users' },
                { label: 'ProgramData', path: 'C:\\ProgramData' },
            ]
        }
        return [
            { label: 'Root (/)', path: '/' },
            { label: '/etc', path: '/etc' },
            { label: '/var/www', path: '/var/www' },
            { label: '/home', path: '/home' },
            { label: '/root', path: '/root' },
            { label: '/tmp', path: '/tmp' },
        ]
    }, [osInfo])

    const activeLang = useMemo(
        () => (activeTab ? getLanguageForFile(activeTab.name) : null),
        [activeTab]
    )

    const editorExtensions = useMemo(() => {
        if (!activeLang) return []
        const saveKeymap = keymap.of([
            {
                key: 'Mod-s',
                preventDefault: true,
                run: () => {
                    saveActiveRef.current()
                    return true
                },
            },
        ])
        const fontTheme = EditorView.theme({
            '&': { fontSize: `${editorFontSize}px`, height: '100%' },
            '.cm-scroller': {
                fontFamily:
                    '"JetBrains Mono", "Fira Code", "Cascadia Code", Menlo, Monaco, Consolas, monospace',
            },
        })
        const exts = [saveKeymap, fontTheme, ...activeLang.extensions]
        if (wordWrap) exts.push(EditorView.lineWrapping)
        return exts
    }, [activeLang, editorFontSize, wordWrap])

    const isDirty = (t: OpenTab) => t.content !== t.savedContent
    const writeDisabled = !listing || (listing.platform === 'windows' && currentPath === '/')
    const ghostBtn =
        'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md bg-transparent border-0 text-xs font-medium text-accent-500 hover:text-foreground hover:bg-accent-100 disabled:opacity-40 transition-colors cursor-pointer'
    const iconBtn =
        'inline-flex items-center justify-center h-8 w-8 rounded-md bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 disabled:opacity-40 transition-colors cursor-pointer'

    const openEntry = (entry: FileEntry) => {
        if (entry.is_dir) {
            setActivePath(null)
            loadDirectory(entry.path)
        } else {
            openFileInTab(entry)
        }
    }

    return (
        <div
            className='h-screen w-full flex flex-col bg-background text-foreground overflow-hidden'
            onDragOver={e => {
                e.preventDefault()
                if (!activeTab && !writeDisabled) setDragOver(true)
            }}
            onDragLeave={e => {
                if (e.currentTarget === e.target) setDragOver(false)
            }}
            onDrop={e => {
                e.preventDefault()
                setDragOver(false)
                if (!activeTab && !writeDisabled && e.dataTransfer.files?.length) {
                    handleUploadFiles(e.dataTransfer.files)
                }
            }}
        >
            <input
                ref={uploadInputRef}
                type='file'
                multiple
                className='hidden'
                onChange={e => handleUploadFiles(e.target.files)}
            />

            {/* Top Navigation & Action Bar */}
            <div className='h-12 px-3 flex items-center justify-between gap-2 bg-primary border-b border-accent-200 shrink-0'>
                <div className='flex items-center gap-1 min-w-0 flex-1'>
                    {listing?.parent && (
                        <button
                            type='button'
                            onClick={() => {
                                setActivePath(null)
                                loadDirectory(listing.parent!)
                            }}
                            title='Parent folder'
                            className={iconBtn}
                        >
                            <ArrowLeftIcon className='w-4 h-4' />
                        </button>
                    )}

                    {editingPath ? (
                        <form
                            onSubmit={e => {
                                e.preventDefault()
                                setEditingPath(false)
                                if (pathInput.trim()) {
                                    setActivePath(null)
                                    loadDirectory(pathInput.trim())
                                }
                            }}
                            className='flex-1 max-w-md'
                        >
                            <input
                                autoFocus
                                value={pathInput}
                                onChange={e => setPathInput(e.target.value)}
                                onBlur={() => setEditingPath(false)}
                                className='h-8 w-full px-2.5 rounded-md bg-background border border-foreground text-xs font-mono text-foreground focus:outline-none'
                            />
                        </form>
                    ) : (
                        <div className='flex items-center gap-0.5 min-w-0 overflow-x-auto scrollbar-hide'>
                            {breadcrumbs.map((bc, idx) => (
                                <div key={bc.path} className='flex items-center shrink-0'>
                                    {idx > 0 && (
                                        <ChevronRightIcon className='w-3.5 h-3.5 text-accent-400 mx-0.5' />
                                    )}
                                    <button
                                        type='button'
                                        onClick={() => {
                                            setActivePath(null)
                                            loadDirectory(bc.path)
                                        }}
                                        className='px-2 py-1 rounded-md bg-transparent border-0 text-xs font-mono text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'
                                    >
                                        {bc.label}
                                    </button>
                                </div>
                            ))}
                            <button
                                type='button'
                                onClick={() => setEditingPath(true)}
                                title='Edit path'
                                className='px-1.5 py-1 rounded-md bg-transparent border-0 text-xs text-accent-400 hover:text-foreground hover:bg-accent-100 cursor-pointer'
                            >
                                ✎
                            </button>
                        </div>
                    )}
                </div>

                {/* Right Toolbar: Search, View Toggle, Actions */}
                <div className='flex items-center gap-1 shrink-0'>
                    <div className='relative hidden sm:block mr-1'>
                        <MagnifyingGlassIcon className='w-3.5 h-3.5 text-accent-400 absolute left-2.5 top-1/2 -translate-y-1/2' />
                        <input
                            value={dirFilter}
                            onChange={e => setDirFilter(e.target.value)}
                            placeholder='Search…'
                            className='h-8 w-40 lg:w-52 bg-background border border-accent-200 rounded-md pl-8 pr-2.5 text-xs text-foreground placeholder:text-accent-400 focus:outline-none focus:border-foreground'
                        />
                    </div>

                    {/* List / Grid Toggle */}
                    <div className='inline-flex items-center p-0.5 rounded-md bg-background border border-accent-200'>
                        <button
                            type='button'
                            onClick={() => {
                                setActivePath(null)
                                changeViewMode('list')
                            }}
                            title='List view'
                            className={`inline-flex items-center justify-center h-7 w-7 rounded border-0 transition-colors cursor-pointer ${
                                viewMode === 'list' && !activeTab
                                    ? 'bg-accent-200 text-foreground'
                                    : 'bg-transparent text-accent-500 hover:text-foreground'
                            }`}
                        >
                            <Bars3Icon className='w-4 h-4' />
                        </button>
                        <button
                            type='button'
                            onClick={() => {
                                setActivePath(null)
                                changeViewMode('grid')
                            }}
                            title='Grid view'
                            className={`inline-flex items-center justify-center h-7 w-7 rounded border-0 transition-colors cursor-pointer ${
                                viewMode === 'grid' && !activeTab
                                    ? 'bg-accent-200 text-foreground'
                                    : 'bg-transparent text-accent-500 hover:text-foreground'
                            }`}
                        >
                            <Squares2X2Icon className='w-4 h-4' />
                        </button>
                    </div>

                    <button
                        type='button'
                        disabled={writeDisabled}
                        onClick={() => {
                            setCreateName('')
                            setCreateModal('file')
                        }}
                        className={ghostBtn}
                        title='New File'
                    >
                        <DocumentPlusIcon className='w-4 h-4' />
                        <span className='hidden xl:inline'>New file</span>
                    </button>
                    <button
                        type='button'
                        disabled={writeDisabled}
                        onClick={() => {
                            setCreateName('')
                            setCreateModal('directory')
                        }}
                        className={ghostBtn}
                        title='New Folder'
                    >
                        <FolderPlusIcon className='w-4 h-4' />
                        <span className='hidden xl:inline'>New folder</span>
                    </button>
                    <button
                        type='button'
                        disabled={uploading || writeDisabled}
                        onClick={() => uploadInputRef.current?.click()}
                        className='inline-flex items-center gap-1.5 h-8 px-3 rounded-md border-0 bg-foreground hover:opacity-80 disabled:opacity-40 text-background text-xs font-medium transition-colors cursor-pointer'
                        title='Upload files'
                    >
                        <ArrowUpTrayIcon className='w-4 h-4' />
                        <span className='hidden md:inline'>
                            {uploading ? 'Uploading…' : 'Upload'}
                        </span>
                    </button>

                    {selectedPaths.size > 0 && (
                        <button
                            type='button'
                            onClick={() => setDeleteConfirmPaths(Array.from(selectedPaths))}
                            className='inline-flex items-center gap-1 h-8 px-2.5 rounded-md border-0 bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 text-xs font-medium transition-colors cursor-pointer'
                        >
                            <TrashIcon className='w-4 h-4' />
                            <span>{selectedPaths.size}</span>
                        </button>
                    )}

                    <button
                        type='button'
                        onClick={() => loadDirectory(currentPath || undefined)}
                        className={iconBtn}
                        title='Refresh'
                    >
                        <ArrowPathIcon className={`w-4 h-4 ${dirLoading ? 'animate-spin' : ''}`} />
                    </button>
                </div>
            </div>

            {uploadProgress && (
                <div className='px-3 py-1.5 bg-primary border-b border-accent-200 flex items-center gap-3 text-xs shrink-0'>
                    <span className='font-mono truncate max-w-xs'>{uploadProgress.name}</span>
                    <div className='flex-1 h-1.5 rounded-full bg-accent-200 overflow-hidden'>
                        <div
                            className='h-full bg-foreground transition-all duration-150'
                            style={{
                                width: `${uploadProgress.total > 0 ? Math.round((uploadProgress.loaded / uploadProgress.total) * 100) : 100}%`,
                            }}
                        />
                    </div>
                    <span className='font-mono text-accent-500 shrink-0'>
                        {formatBytes(uploadProgress.loaded)} / {formatBytes(uploadProgress.total)}
                    </span>
                    <button
                        type='button'
                        onClick={() => uploadAbortRef.current?.abort()}
                        className='px-2 py-0.5 rounded bg-transparent border-0 text-rose-500 hover:bg-rose-500/10 cursor-pointer'
                    >
                        Cancel
                    </button>
                </div>
            )}

            {/* Open Tabs Bar (shown whenever at least 1 file tab is open) */}
            {tabs.length > 0 && (
                <div className='h-9 flex items-center bg-primary border-b border-accent-200 overflow-x-auto scrollbar-hide shrink-0'>
                    <button
                        type='button'
                        onClick={() => setActivePath(null)}
                        className={`flex items-center gap-1.5 px-3 h-full text-xs border-0 border-r border-accent-200 shrink-0 transition-colors cursor-pointer ${
                            activePath === null
                                ? 'bg-background text-foreground border-t-2 border-t-foreground font-medium'
                                : 'bg-transparent text-accent-500 hover:text-foreground hover:bg-accent-100'
                        }`}
                    >
                        <FolderOpenIcon className='w-3.5 h-3.5' />
                        <span>Files</span>
                    </button>

                    {tabs.map(tab => {
                        const active = tab.path === activePath
                        const dirty = isDirty(tab)
                        return (
                            <div
                                key={tab.path}
                                onClick={() => setActivePath(tab.path)}
                                className={`flex items-center gap-2 px-3 h-full text-xs cursor-pointer border-r border-accent-200 shrink-0 transition-colors ${
                                    active
                                        ? 'bg-background text-foreground border-t-2 border-t-foreground font-medium'
                                        : 'text-accent-500 hover:text-foreground hover:bg-accent-100'
                                }`}
                            >
                                <span className='font-mono'>{tab.name}</span>
                                {dirty && (
                                    <span
                                        className='w-1.5 h-1.5 rounded-full bg-foreground'
                                        title='Unsaved'
                                    />
                                )}
                                <button
                                    type='button'
                                    onClick={e => {
                                        e.stopPropagation()
                                        closeTab(tab.path)
                                    }}
                                    className='p-0.5 rounded bg-transparent border-0 hover:bg-accent-200/70 text-accent-400 hover:text-foreground cursor-pointer'
                                >
                                    <XMarkIcon className='w-3 h-3' />
                                </button>
                            </div>
                        )
                    })}
                </div>
            )}

            {/* Main Body: Full-Height Left Sidebar + Full-Width Content (List/Grid OR Editor) */}
            <div className='flex flex-1 min-h-0 overflow-hidden'>
                {/* Left Places & Folder Navigation (hidden on small screens, full height on desktop) */}
                <aside className='hidden md:flex flex-col w-56 shrink-0 border-r border-accent-200 bg-primary overflow-hidden'>
                    <div className='p-2.5 border-b border-accent-200 shrink-0'>
                        <p className='px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-accent-400'>
                            Places
                        </p>
                        <div className='space-y-0.5'>
                            {quickPlaces.map(place => {
                                const isCurrent = currentPath === place.path && !activeTab
                                return (
                                    <button
                                        key={place.path}
                                        type='button'
                                        onClick={() => {
                                            setActivePath(null)
                                            loadDirectory(place.path)
                                        }}
                                        className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md border-0 text-xs font-medium text-left transition-colors cursor-pointer ${
                                            isCurrent
                                                ? 'bg-accent-200 text-foreground'
                                                : 'bg-transparent text-accent-500 hover:text-foreground hover:bg-accent-100'
                                        }`}
                                    >
                                        <FolderIcon className='w-4 h-4 shrink-0' />
                                        <span className='truncate font-mono'>{place.label}</span>
                                    </button>
                                )
                            })}
                        </div>
                    </div>

                    <div className='flex-1 min-h-0 overflow-y-auto p-2.5'>
                        <p className='px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-accent-400'>
                            Folders
                        </p>
                        {subDirectories.length === 0 ? (
                            <p className='px-2 py-1 text-xs text-accent-400'>No subfolders</p>
                        ) : (
                            <div className='space-y-0.5'>
                                {subDirectories.map(dir => (
                                    <button
                                        key={dir.path}
                                        type='button'
                                        onClick={() => {
                                            setActivePath(null)
                                            loadDirectory(dir.path)
                                        }}
                                        className='w-full flex items-center gap-2 px-2 py-1.5 rounded-md bg-transparent border-0 text-xs text-accent-500 hover:text-foreground hover:bg-accent-100 text-left transition-colors cursor-pointer'
                                    >
                                        <FolderIcon className='w-4 h-4 text-foreground shrink-0' />
                                        <span className='truncate font-mono'>{dir.name}</span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </aside>

                {/* Main Content Area: Either Full-Width List/Grid Browser OR Full-Width Code Editor */}
                <main className='relative flex-1 min-w-0 flex flex-col bg-background overflow-hidden'>
                    {activeTab ? (
                        <>
                            {/* Editor Sub-Toolbar */}
                            <div className='h-9 px-3 flex items-center justify-between gap-2 bg-primary/60 border-b border-accent-200 text-xs shrink-0'>
                                <span className='font-mono text-accent-500 truncate'>
                                    {activeTab.path}
                                </span>
                                <div className='flex items-center gap-1 shrink-0'>
                                    <button
                                        type='button'
                                        onClick={() => {
                                            if (cmRef.current?.view) {
                                                openSearchPanel(cmRef.current.view)
                                                cmRef.current.view.focus()
                                            }
                                        }}
                                        className={ghostBtn}
                                    >
                                        Find
                                    </button>
                                    <button
                                        type='button'
                                        onClick={() => setWordWrap(w => !w)}
                                        className={`h-7 px-2 rounded-md border-0 text-xs font-medium cursor-pointer transition-colors ${
                                            wordWrap
                                                ? 'bg-accent-200 text-foreground'
                                                : 'bg-transparent text-accent-500 hover:text-foreground hover:bg-accent-100'
                                        }`}
                                    >
                                        Wrap
                                    </button>
                                    <select
                                        value={editorFontSize}
                                        onChange={e => setEditorFontSize(Number(e.target.value))}
                                        className='h-7 bg-background border border-accent-200 rounded-md px-1.5 text-xs text-foreground focus:outline-none'
                                    >
                                        {[12, 13, 14, 15, 16, 18].map(sz => (
                                            <option key={sz} value={sz}>
                                                {sz}px
                                            </option>
                                        ))}
                                    </select>
                                    <a
                                        href={getDownloadUrl(uuid, activeTab.path)}
                                        target='_blank'
                                        rel='noreferrer'
                                        className={ghostBtn}
                                    >
                                        Download
                                    </a>
                                    {activeTab.isChunked && (
                                        <div className='flex items-center gap-1 mr-1'>
                                            <span className='text-[11px] font-mono text-accent-400 hidden sm:inline'>
                                                {formatBytes(activeTab.chunkOffset ?? 0)}–{formatBytes((activeTab.chunkOffset ?? 0) + (activeTab.chunkLength ?? 0))} / {formatBytes(activeTab.size)}
                                            </span>
                                            <button
                                                type='button'
                                                disabled={(activeTab.chunkOffset ?? 0) <= 0}
                                                onClick={() => loadFileChunkOffset(activeTab.path, (activeTab.chunkOffset ?? 0) - 262144)}
                                                className={ghostBtn}
                                            >
                                                Prev
                                            </button>
                                            <button
                                                type='button'
                                                disabled={!activeTab.hasMore}
                                                onClick={() => loadFileChunkOffset(activeTab.path, (activeTab.chunkOffset ?? 0) + 262144)}
                                                className={ghostBtn}
                                            >
                                                Next
                                            </button>
                                        </div>
                                    )}
                                    {!activeTab.isBinary && !activeTab.tooLarge && !activeTab.isChunked && (
                                        <button
                                            type='button'
                                            disabled={!isDirty(activeTab) || activeTab.saving}
                                            onClick={() => saveTab(activeTab.path)}
                                            className={`h-7 px-3 rounded-md border-0 text-xs font-medium transition-colors cursor-pointer ${
                                                isDirty(activeTab)
                                                    ? 'bg-foreground hover:opacity-80 text-background'
                                                    : 'bg-accent-100 text-accent-400 cursor-default'
                                            }`}
                                        >
                                            {activeTab.saving ? 'Saving…' : 'Save'}
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Editor Surface */}
                            <div className='flex-1 min-h-0 overflow-auto'>
                                {activeTab.loading ? (
                                    <div className='h-full flex items-center justify-center'>
                                        <Loader size='sm' />
                                    </div>
                                ) : activeTab.isBinary || activeTab.tooLarge ? (
                                    <div className='h-full flex flex-col items-center justify-center gap-3 p-8 text-center'>
                                        <DocumentIcon className='w-10 h-10 text-accent-400' />
                                        <p className='text-sm text-foreground font-medium'>
                                            {activeTab.tooLarge
                                                ? `File is too large to edit (${formatBytes(activeTab.size)})`
                                                : `Binary file (${formatBytes(activeTab.size)})`}
                                        </p>
                                        <a
                                            href={getDownloadUrl(uuid, activeTab.path)}
                                            target='_blank'
                                            rel='noreferrer'
                                            className='inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md bg-foreground hover:opacity-80 text-background text-xs font-medium'
                                        >
                                            <ArrowDownTrayIcon className='w-4 h-4' />
                                            Download
                                        </a>
                                    </div>
                                ) : (
                                    <CodeMirror
                                        ref={cmRef}
                                        value={activeTab.content}
                                        height='100%'
                                        readOnly={Boolean(activeTab.isChunked)}
                                        theme={theme === 'light' ? 'light' : oneDark}
                                        extensions={editorExtensions}
                                        basicSetup={{
                                            lineNumbers: true,
                                            highlightActiveLineGutter: true,
                                            foldGutter: true,
                                            dropCursor: true,
                                            allowMultipleSelections: true,
                                            indentOnInput: true,
                                            bracketMatching: true,
                                            closeBrackets: true,
                                            autocompletion: true,
                                            highlightActiveLine: true,
                                            highlightSelectionMatches: true,
                                            searchKeymap: true,
                                        }}
                                        onChange={value => {
                                            const target = activeTab.path
                                            setTabs(prev =>
                                                prev.map(t =>
                                                    t.path === target ? { ...t, content: value } : t
                                                )
                                            )
                                        }}
                                        onUpdate={vu => {
                                            const pos = vu.state.selection.main.head
                                            const ln = vu.state.doc.lineAt(pos)
                                            setCursorPos({
                                                line: ln.number,
                                                col: pos - ln.from + 1,
                                            })
                                        }}
                                        className='h-full'
                                    />
                                )}
                            </div>
                        </>
                    ) : (
                        /* Full-Width File Browser (List View / Grid View) */
                        <div className='flex-1 min-h-0 overflow-y-auto'>
                            {dirLoading ? (
                                <div className='h-full flex items-center justify-center'>
                                    <Loader size='sm' />
                                </div>
                            ) : dirError ? (
                                <div className='h-full flex flex-col items-center justify-center gap-2 p-8 text-center'>
                                    <ExclamationTriangleIcon className='w-8 h-8 text-amber-500' />
                                    <p className='text-sm text-foreground max-w-md'>{dirError}</p>
                                </div>
                            ) : sortedEntries.length === 0 ? (
                                <div className='h-full flex flex-col items-center justify-center gap-2 p-8 text-accent-400'>
                                    <FolderOpenIcon className='w-10 h-10 opacity-50' />
                                    <p className='text-sm'>
                                        {dirFilter ? 'No matching files' : 'This folder is empty'}
                                    </p>
                                </div>
                            ) : viewMode === 'list' ? (
                                <table className='w-full text-left border-collapse'>
                                    <thead className='sticky top-0 z-10 bg-primary border-b border-accent-200 text-[11px] uppercase tracking-wider text-accent-400'>
                                        <tr>
                                            <th className='w-10 px-3 py-2.5'>
                                                {selectableEntries.length > 0 && (
                                                    <Checkbox
                                                        size='xs'
                                                        checked={allSelected}
                                                        onChange={toggleSelectAll}
                                                    />
                                                )}
                                            </th>
                                            <th className='px-2 py-2.5'>
                                                <button
                                                    type='button'
                                                    onClick={() => toggleSort('name')}
                                                    className='bg-transparent border-0 p-0 text-[11px] uppercase tracking-wider font-semibold text-accent-400 hover:text-foreground cursor-pointer'
                                                >
                                                    Name {sortField === 'name' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                                                </button>
                                            </th>
                                            <th className='px-3 py-2.5 w-28 hidden sm:table-cell'>
                                                <button
                                                    type='button'
                                                    onClick={() => toggleSort('size')}
                                                    className='bg-transparent border-0 p-0 text-[11px] uppercase tracking-wider font-semibold text-accent-400 hover:text-foreground cursor-pointer'
                                                >
                                                    Size {sortField === 'size' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                                                </button>
                                            </th>
                                            <th className='px-3 py-2.5 w-32 hidden lg:table-cell font-semibold'>
                                                Permissions
                                            </th>
                                            <th className='px-3 py-2.5 w-44 hidden md:table-cell'>
                                                <button
                                                    type='button'
                                                    onClick={() => toggleSort('modified')}
                                                    className='bg-transparent border-0 p-0 text-[11px] uppercase tracking-wider font-semibold text-accent-400 hover:text-foreground cursor-pointer'
                                                >
                                                    Modified {sortField === 'modified' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                                                </button>
                                            </th>
                                            <th className='px-3 py-2.5 w-28 text-right font-semibold'>
                                                Actions
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className='divide-y divide-accent-200/60 text-xs'>
                                        {sortedEntries.map(entry => {
                                            const checked = selectedPaths.has(entry.path)
                                            return (
                                                <tr
                                                    key={entry.path}
                                                    className={`group transition-colors ${
                                                        checked
                                                            ? 'bg-accent-200'
                                                            : 'hover:bg-accent-100/70'
                                                    }`}
                                                >
                                                    <td className='px-3 py-2'>
                                                        {entry.permissions !== 'DRIVE' && (
                                                            <Checkbox
                                                                size='xs'
                                                                checked={checked}
                                                                onChange={e => {
                                                                    const isChecked = e.currentTarget.checked
                                                                    setSelectedPaths(prev => {
                                                                        const next = new Set(prev)
                                                                        isChecked
                                                                            ? next.add(entry.path)
                                                                            : next.delete(entry.path)
                                                                        return next
                                                                    })
                                                                }}
                                                            />
                                                        )}
                                                    </td>
                                                    <td
                                                        onClick={() => openEntry(entry)}
                                                        className='px-2 py-2 cursor-pointer'
                                                    >
                                                        <div className='flex items-center gap-2.5 min-w-0'>
                                                            {entry.is_dir ? (
                                                                <FolderIcon className='w-4 h-4 text-foreground shrink-0' />
                                                            ) : (
                                                                <DocumentIcon className='w-4 h-4 text-accent-400 shrink-0' />
                                                            )}
                                                            <span className='font-mono text-foreground truncate'>
                                                                {entry.name}
                                                            </span>
                                                            {entry.is_symlink && entry.symlink_target && (
                                                                <span className='hidden xl:inline text-[11px] font-mono text-accent-400 truncate'>
                                                                    → {entry.symlink_target}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className='px-3 py-2 font-mono text-accent-500 hidden sm:table-cell'>
                                                        {entry.is_dir ? '—' : formatBytes(entry.size)}
                                                    </td>
                                                    <td className='px-3 py-2 font-mono text-accent-400 hidden lg:table-cell'>
                                                        {entry.permissions}
                                                    </td>
                                                    <td className='px-3 py-2 text-accent-500 hidden md:table-cell'>
                                                        {formatDate(entry.modified)}
                                                    </td>
                                                    <td className='px-3 py-2'>
                                                        {entry.permissions !== 'DRIVE' && (
                                                            <div className='flex items-center justify-end gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity'>
                                                                {!entry.is_dir && (
                                                                    <a
                                                                        href={getDownloadUrl(uuid, entry.path)}
                                                                        target='_blank'
                                                                        rel='noreferrer'
                                                                        title='Download'
                                                                        className='p-1 rounded text-accent-500 hover:text-foreground hover:bg-accent-200/70'
                                                                    >
                                                                        <ArrowDownTrayIcon className='w-4 h-4' />
                                                                    </a>
                                                                )}
                                                                <button
                                                                    type='button'
                                                                    onClick={() => {
                                                                        setRenameTarget(entry)
                                                                        setRenameName(entry.name)
                                                                    }}
                                                                    title='Rename'
                                                                    className='p-1 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-200/70 cursor-pointer'
                                                                >
                                                                    <PencilSquareIcon className='w-4 h-4' />
                                                                </button>
                                                                <button
                                                                    type='button'
                                                                    onClick={() =>
                                                                        setDeleteConfirmPaths([entry.path])
                                                                    }
                                                                    title='Delete'
                                                                    className='p-1 rounded bg-transparent border-0 text-accent-500 hover:text-rose-500 hover:bg-rose-500/15 cursor-pointer'
                                                                >
                                                                    <TrashIcon className='w-4 h-4' />
                                                                </button>
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                            )
                                        })}
                                    </tbody>
                                </table>
                            ) : (
                                /* Grid View */
                                <div className='p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3'>
                                    {sortedEntries.map(entry => {
                                        const checked = selectedPaths.has(entry.path)
                                        return (
                                            <div
                                                key={entry.path}
                                                className={`group relative flex flex-col items-center p-3.5 rounded-lg border transition-colors cursor-pointer ${
                                                    checked
                                                        ? 'bg-accent-200 border-foreground'
                                                        : 'bg-primary border-accent-200 hover:border-foreground'
                                                }`}
                                                onClick={() => openEntry(entry)}
                                            >
                                                {entry.permissions !== 'DRIVE' && (
                                                    <div
                                                        onClick={e => e.stopPropagation()}
                                                        className={`absolute top-2 left-2 transition-opacity ${
                                                            checked ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                                                        }`}
                                                    >
                                                        <Checkbox
                                                            size='xs'
                                                            checked={checked}
                                                            onChange={e => {
                                                                const isChecked = e.currentTarget.checked
                                                                setSelectedPaths(prev => {
                                                                    const next = new Set(prev)
                                                                    isChecked
                                                                        ? next.add(entry.path)
                                                                        : next.delete(entry.path)
                                                                    return next
                                                                })
                                                            }}
                                                        />
                                                    </div>
                                                )}

                                                {entry.permissions !== 'DRIVE' && (
                                                    <div
                                                        onClick={e => e.stopPropagation()}
                                                        className='absolute top-1.5 right-1.5 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity'
                                                    >
                                                        <button
                                                            type='button'
                                                            onClick={() => {
                                                                setRenameTarget(entry)
                                                                setRenameName(entry.name)
                                                            }}
                                                            title='Rename'
                                                            className='p-1 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 cursor-pointer'
                                                        >
                                                            <PencilSquareIcon className='w-3.5 h-3.5' />
                                                        </button>
                                                        <button
                                                            type='button'
                                                            onClick={() =>
                                                                setDeleteConfirmPaths([entry.path])
                                                            }
                                                            title='Delete'
                                                            className='p-1 rounded bg-transparent border-0 text-accent-500 hover:text-rose-500 hover:bg-rose-500/15 cursor-pointer'
                                                        >
                                                            <TrashIcon className='w-3.5 h-3.5' />
                                                        </button>
                                                    </div>
                                                )}

                                                <div className='my-2'>
                                                    {entry.is_dir ? (
                                                        <FolderIcon className='w-10 h-10 text-foreground' />
                                                    ) : (
                                                        <DocumentIcon className='w-10 h-10 text-accent-400' />
                                                    )}
                                                </div>

                                                <span
                                                    title={entry.name}
                                                    className='w-full text-center text-xs font-mono text-foreground truncate'
                                                >
                                                    {entry.name}
                                                </span>
                                                <span className='mt-0.5 text-[11px] text-accent-400'>
                                                    {entry.is_dir ? 'Folder' : formatBytes(entry.size)}
                                                </span>
                                            </div>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Drag-and-drop upload indicator */}
                    {dragOver && (
                        <div className='absolute inset-0 z-30 flex items-center justify-center bg-background/80 border-2 border-dashed border-foreground m-2 rounded-lg pointer-events-none'>
                            <div className='flex flex-col items-center gap-2 text-foreground'>
                                <ArrowUpTrayIcon className='w-8 h-8' />
                                <span className='text-sm font-medium'>
                                    Drop files to upload into {currentPath}
                                </span>
                            </div>
                        </div>
                    )}
                </main>
            </div>

            {/* Slim Bottom Status Bar */}
            <div className='h-7 px-3 flex items-center justify-between bg-primary border-t border-accent-200 text-[11px] text-accent-500 shrink-0'>
                <span>
                    {listing
                        ? `${sortedEntries.length} items${selectedPaths.size > 0 ? ` · ${selectedPaths.size} selected` : ''}`
                        : ''}
                </span>
                {activeTab && !activeTab.loading && (
                    <div className='flex items-center gap-3 font-mono'>
                        <span>
                            Ln {cursorPos.line}, Col {cursorPos.col}
                        </span>
                        <span>{formatBytes(activeTab.size)}</span>
                        <span>UTF-8</span>
                        <span className='text-foreground'>
                            {activeLang?.label || 'Plain Text'}
                        </span>
                    </div>
                )}
            </div>

            <Modal
                opened={createModal !== null}
                onClose={() => setCreateModal(null)}
                title={createModal === 'directory' ? 'New Folder' : 'New File'}
                centered
            >
                <div className='space-y-4'>
                    <TextInput
                        label='Name'
                        placeholder={createModal === 'directory' ? 'folder-name' : 'filename.conf'}
                        value={createName}
                        onChange={e => setCreateName(e.currentTarget.value)}
                        onKeyDown={e => {
                            if (e.key === 'Enter') handleCreateSubmit()
                        }}
                        autoFocus
                    />
                    <div className='flex justify-end gap-2'>
                        <Button variant='subtle' onClick={() => setCreateModal(null)}>
                            Cancel
                        </Button>
                        <Button loading={modalBusy} onClick={handleCreateSubmit}>
                            Create
                        </Button>
                    </div>
                </div>
            </Modal>

            <Modal
                opened={renameTarget !== null}
                onClose={() => setRenameTarget(null)}
                title='Rename'
                centered
            >
                <div className='space-y-4'>
                    <TextInput
                        label='New Name'
                        value={renameName}
                        onChange={e => setRenameName(e.currentTarget.value)}
                        onKeyDown={e => {
                            if (e.key === 'Enter') handleRenameSubmit()
                        }}
                        autoFocus
                    />
                    <div className='flex justify-end gap-2'>
                        <Button variant='subtle' onClick={() => setRenameTarget(null)}>
                            Cancel
                        </Button>
                        <Button loading={modalBusy} onClick={handleRenameSubmit}>
                            Rename
                        </Button>
                    </div>
                </div>
            </Modal>

            <Modal
                opened={deleteConfirmPaths !== null}
                onClose={() => setDeleteConfirmPaths(null)}
                title='Delete'
                centered
            >
                <div className='space-y-4'>
                    <p className='text-sm text-accent-500'>
                        Permanently delete {deleteConfirmPaths?.length || 0} item(s)?
                    </p>
                    <div className='max-h-32 overflow-y-auto bg-background border border-accent-200 rounded p-2 text-xs font-mono space-y-1'>
                        {deleteConfirmPaths?.map(p => (
                            <div key={p} className='truncate'>
                                {p}
                            </div>
                        ))}
                    </div>
                    <div className='flex justify-end gap-2'>
                        <Button variant='subtle' onClick={() => setDeleteConfirmPaths(null)}>
                            Cancel
                        </Button>
                        <Button color='red' loading={modalBusy} onClick={handleDeleteConfirm}>
                            Delete
                        </Button>
                    </div>
                </div>
            </Modal>
        </div>
    )
}
