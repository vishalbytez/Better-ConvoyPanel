import createConsoleSession from '@/api/server/createConsoleSession'
import { ConvoyTerminal } from '@/components/servers/display/engine/ConvoyTerminal'
import { showNotification } from '@mantine/notifications'
import {
    ArrowsPointingOutIcon,
    ArrowDownTrayIcon,
    ArrowPathIcon,
    ClipboardDocumentIcon,
    ClipboardIcon,
    ComputerDesktopIcon,
    MagnifyingGlassIcon,
    MinusIcon,
    PlusIcon,
    TrashIcon,
    XMarkIcon,
} from '@heroicons/react/24/outline'
import { useCallback, useEffect, useRef, useState } from 'react'

interface Props {
    uuid: string
    serverName: string
    onSwitchToGraphical?: () => void
    onAutoFallback?: () => void
}

type ConnStatus = 'connecting' | 'connected' | 'disconnected' | 'error'

const utf8Encoder = new TextEncoder()
const utf8Decoder = new TextDecoder()

export default function TerminalCanvasPane({
    uuid,
    serverName,
    onSwitchToGraphical,
    onAutoFallback,
}: Props) {
    const wrapperRef = useRef<HTMLDivElement | null>(null)
    const canvasRef = useRef<HTMLCanvasElement | null>(null)
    const termRef = useRef<ConvoyTerminal | null>(null)
    const wsRef = useRef<WebSocket | null>(null)
    const logChunksRef = useRef<string[]>([])
    const pointerInsideRef = useRef<boolean>(false)

    const [status, setStatus] = useState<ConnStatus>('connecting')
    const [fontSize, setFontSize] = useState<number>(14)
    const [searchOpen, setSearchOpen] = useState(false)
    const [searchQuery, setSearchQuery] = useState('')
    const [reconnectNonce, setReconnectNonce] = useState(0)

    const [showBar, setShowBar] = useState<boolean>(true)
    const barHoverRef = useRef<boolean>(false)
    useEffect(() => {
        const t = window.setTimeout(() => {
            if (!barHoverRef.current) setShowBar(false)
        }, 2500)
        return () => clearTimeout(t)
    }, [])
    const onSurfaceMove = (e: React.MouseEvent<HTMLDivElement>) => {
        const rect = e.currentTarget.getBoundingClientRect()
        const y = e.clientY - rect.top
        if (y < 16) setShowBar(true)
        else if (y > 72 && !barHoverRef.current) setShowBar(false)
    }

    const sendRaw = useCallback((text: string) => {
        const ws = wsRef.current
        if (!ws || ws.readyState !== WebSocket.OPEN || !text) return
        const byteLen = utf8Encoder.encode(text).length
        ws.send(`0:${byteLen}:${text}`)
    }, [])

    const copySelection = useCallback(async () => {
        const term = termRef.current
        if (!term) return
        const sel = term.getSelection()
        if (!sel) {
            showNotification({ message: 'Select text first.', color: 'blue' })
            return
        }
        try {
            await navigator.clipboard.writeText(sel)
            showNotification({ message: 'Copied.', color: 'teal' })
        } catch {
            try {
                const ta = document.createElement('textarea')
                ta.value = sel
                ta.style.position = 'fixed'
                ta.style.opacity = '0'
                document.body.appendChild(ta)
                ta.focus()
                ta.select()
                document.execCommand('copy')
                document.body.removeChild(ta)
                canvasRef.current?.focus()
                showNotification({ message: 'Copied.', color: 'teal' })
            } catch {
                showNotification({ message: 'Clipboard denied.', color: 'red' })
            }
        }
    }, [])

    const pasteClipboard = useCallback(async () => {
        try {
            const text = await navigator.clipboard.readText()
            if (!text) return
            const term = termRef.current
            if (term?.bracketedPaste) {
                sendRaw(`\x1b[200~${text}\x1b[201~`)
            } else {
                sendRaw(text)
            }
            canvasRef.current?.focus()
        } catch {
            showNotification({ message: 'Clipboard read blocked.', color: 'red' })
        }
    }, [sendRaw])

    const downloadLog = () => {
        const blob = new Blob([logChunksRef.current.join('')], {
            type: 'text/plain;charset=utf-8',
        })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `session-${uuid.slice(0, 8)}.log`
        a.click()
        URL.revokeObjectURL(url)
    }

    const toggleFullscreen = () => {
        if (!wrapperRef.current) return
        if (!document.fullscreenElement) {
            wrapperRef.current.requestFullscreen().catch(() => {})
        } else {
            document.exitFullscreen().catch(() => {})
        }
    }

    useEffect(() => {
        termRef.current?.setFontSize(fontSize)
    }, [fontSize])

    // Capture-phase listener so Ctrl+Shift+C / Ctrl+Shift+V work natively without opening DevTools
    useEffect(() => {
        const handleWindowKeyDown = (ev: KeyboardEvent) => {
            const host = wrapperRef.current
            if (!host) return
            const active = document.activeElement
            const isFocused = Boolean(active && host.contains(active))
            if (!isFocused && !pointerInsideRef.current) return

            const key = ev.key.toLowerCase()
            if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && (ev.code === 'KeyC' || key === 'c')) {
                ev.preventDefault()
                ev.stopPropagation()
                ev.stopImmediatePropagation()
                copySelection()
                return
            }
            if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && (ev.code === 'KeyV' || key === 'v')) {
                ev.preventDefault()
                ev.stopPropagation()
                ev.stopImmediatePropagation()
                pasteClipboard()
                return
            }
            if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && (ev.code === 'KeyF' || key === 'f')) {
                ev.preventDefault()
                ev.stopPropagation()
                ev.stopImmediatePropagation()
                setSearchOpen(prev => !prev)
            }
        }

        window.addEventListener('keydown', handleWindowKeyDown, { capture: true })
        return () =>
            window.removeEventListener('keydown', handleWindowKeyDown, {
                capture: true,
            })
    }, [copySelection, pasteClipboard])

    useEffect(() => {
        let disposed = false
        let keepAliveTimer: number | undefined
        let probeTimer: number | undefined
        let fallbackTimer: number | undefined
        let ws: WebSocket | null = null

        const canvas = canvasRef.current
        if (!canvas) return

        logChunksRef.current = []
        setStatus('connecting')

        let handshakeDone = false

        const term = new ConvoyTerminal(canvas, {
            fontSize,
            onData: str => sendRaw(str),
            onResize: (cols, rows) => {
                if (ws && ws.readyState === WebSocket.OPEN && handshakeDone) {
                    ws.send(`1:${cols}:${rows}:`)
                }
            },
        })
        termRef.current = term
        canvas.focus()

        const connect = async () => {
            try {
                const creds = await createConsoleSession(uuid, 'xtermjs')
                if (disposed) return

                let wsUrl: string
                if ('token' in creds) {
                    const proto =
                        window.location.protocol === 'https:' ? 'wss:' : 'ws:'
                    wsUrl = `${proto}//${window.location.host}/_coterm/ws?token=${encodeURIComponent(
                        creds.token
                    )}`
                } else {
                    wsUrl = `wss://${creds.fqdn}:${creds.port}/api2/json/nodes/${encodeURIComponent(
                        creds.node
                    )}/qemu/${creds.vmid}/vncwebsocket?port=${encodeURIComponent(
                        creds.node
                    )}&vncticket=${encodeURIComponent(creds.ticket)}`
                }

                ws = new WebSocket(wsUrl)
                ws.binaryType = 'arraybuffer'
                wsRef.current = ws

                let serialBannerStripped = false
                let gotRealShellOutput = false
                let pendingBanner = ''

                const clearProbeTimers = () => {
                    if (probeTimer) clearTimeout(probeTimer)
                    if (fallbackTimer) clearTimeout(fallbackTimer)
                }

                const BANNER_RE = /^[\r\n]*starting serial terminal on interface serial\d+[\r\n]*/i

                ws.addEventListener('message', event => {
                    if (disposed) return
                    const buf =
                        event.data instanceof ArrayBuffer
                            ? new Uint8Array(event.data)
                            : utf8Encoder.encode(String(event.data))

                    if (
                        !handshakeDone &&
                        buf.length === 2 &&
                        buf[0] === 79 &&
                        buf[1] === 75
                    ) {
                        handshakeDone = true
                        setStatus('connected')
                        term.fitToContainer()
                        ws?.send(`1:${term.cols}:${term.rows}:`)
                        canvas.focus()
                        return
                    }

                    const decoded = utf8Decoder.decode(buf, { stream: true })
                    if (!decoded) return

                    if (
                        /TASK ERROR|serial\d+.*does not exist|Failed to connect to Proxmox/i.test(
                            pendingBanner + decoded
                        ) &&
                        onAutoFallback
                    ) {
                        clearProbeTimers()
                        onAutoFallback()
                        return
                    }

                    if (!serialBannerStripped) {
                        pendingBanner += decoded
                        if (BANNER_RE.test(pendingBanner)) {
                            const cleaned = pendingBanner.replace(BANNER_RE, '')
                            serialBannerStripped = true
                            pendingBanner = ''

                            if (cleaned.trim().length > 0) {
                                gotRealShellOutput = true
                                logChunksRef.current.push(cleaned)
                                term.write(cleaned)
                            } else {
                                if (cleaned.length > 0) term.write(cleaned)
                                probeTimer = window.setTimeout(() => {
                                    if (!disposed && !gotRealShellOutput && ws?.readyState === WebSocket.OPEN) {
                                        ws.send('0:1:\r')
                                    }
                                }, 150)
                                fallbackTimer = window.setTimeout(() => {
                                    if (!disposed && !gotRealShellOutput && onAutoFallback) {
                                        onAutoFallback()
                                    }
                                }, 1800)
                            }
                            return
                        }

                        // Hold initial bytes only while they could still be the Proxmox serial banner
                        const strippedLead = pendingBanner.replace(/^[\r\n]+/, '')
                        const target = 'starting serial terminal on interface serial0'
                        if (
                            strippedLead.length === 0 ||
                            (strippedLead.length < target.length && target.startsWith(strippedLead.toLowerCase()))
                        ) {
                            return
                        }

                        // Not the serial banner — flush immediately
                        serialBannerStripped = true
                        gotRealShellOutput = true
                        const flush = pendingBanner
                        pendingBanner = ''
                        logChunksRef.current.push(flush)
                        term.write(flush)
                        return
                    }

                    if (!gotRealShellOutput && decoded.trim().length > 0) {
                        gotRealShellOutput = true
                        clearProbeTimers()
                    }

                    logChunksRef.current.push(decoded)
                    if (logChunksRef.current.length > 5000) {
                        logChunksRef.current.shift()
                    }
                    term.write(decoded)
                })

                ws.addEventListener('close', () => {
                    clearProbeTimers()
                    if (disposed) return
                    if (!gotRealShellOutput && onAutoFallback) {
                        onAutoFallback()
                        return
                    }
                    setStatus('disconnected')
                    term.writeln('\r\n[Disconnected]')
                })

                ws.addEventListener('error', () => {
                    clearProbeTimers()
                    if (disposed) return
                    if (!gotRealShellOutput && onAutoFallback) {
                        onAutoFallback()
                        return
                    }
                    setStatus('error')
                })

                keepAliveTimer = window.setInterval(() => {
                    if (ws && ws.readyState === WebSocket.OPEN && handshakeDone) {
                        ws.send('2')
                    }
                }, 25000)
            } catch {
                if (!disposed) setStatus('error')
            }
        }

        connect()

        const ro = new ResizeObserver(() => term.fitToContainer())
        if (canvas.parentElement) ro.observe(canvas.parentElement)

        return () => {
            disposed = true
            ro.disconnect()
            if (keepAliveTimer) clearInterval(keepAliveTimer)
            if (probeTimer) clearTimeout(probeTimer)
            if (fallbackTimer) clearTimeout(fallbackTimer)
            if (ws && ws.readyState <= WebSocket.OPEN) ws.close()
            wsRef.current = null
            term.dispose()
            termRef.current = null
        }
    }, [uuid, reconnectNonce])

    const handleCanvasKeyDown = (ev: React.KeyboardEvent<HTMLCanvasElement>) => {
        const key = ev.key.toLowerCase()
        if (
            ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && (ev.code === 'KeyC' || key === 'c' || ev.code === 'KeyV' || key === 'v')) ||
            ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && (ev.code === 'KeyF' || key === 'f'))
        ) {
            ev.preventDefault()
            ev.stopPropagation()
            return
        }

        const seq = termRef.current?.encodeKeyEvent(ev.nativeEvent)
        if (seq !== null && seq !== undefined) {
            ev.preventDefault()
            ev.stopPropagation()
            sendRaw(seq)
        }
    }

    return (
        <div
            ref={wrapperRef}
            onMouseEnter={() => { pointerInsideRef.current = true }}
            onMouseLeave={() => { pointerInsideRef.current = false; if (!barHoverRef.current) setShowBar(false) }}
            onMouseMove={onSurfaceMove}
            title={serverName}
            className='relative flex-1 w-full h-full bg-[#090d16] overflow-hidden'
        >
            {status !== 'connected' && (
                <div className={`absolute top-0 inset-x-0 h-0.5 z-40 ${status === 'connecting' ? 'bg-foreground animate-pulse' : 'bg-rose-500'}`} />
            )}

            {!showBar && (
                <div
                    onMouseEnter={() => setShowBar(true)}
                    className='absolute top-1 left-1/2 -translate-x-1/2 z-30 h-1 w-10 rounded-full bg-accent-400/50 hover:bg-foreground transition-colors cursor-pointer'
                />
            )}

            <div
                onMouseEnter={() => { barHoverRef.current = true; setShowBar(true) }}
                onMouseLeave={() => { barHoverRef.current = false }}
                className={`absolute top-2.5 left-1/2 z-30 -translate-x-1/2 flex items-center gap-0.5 px-1.5 py-1 rounded-lg border border-accent-200 bg-primary/95 text-foreground shadow-lg transition-all duration-150 ${showBar ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4 pointer-events-none'}`}
            >
                <button type='button' title='Copy (Ctrl+Shift+C)' onClick={copySelection} className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'>
                    <ClipboardDocumentIcon className='w-4 h-4' />
                </button>
                <button type='button' title='Paste (Ctrl+Shift+V)' onClick={pasteClipboard} className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'>
                    <ClipboardIcon className='w-4 h-4' />
                </button>
                <button
                    type='button'
                    title='Find (Ctrl+F)'
                    onClick={() => setSearchOpen(s => !s)}
                    className={`inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer ${searchOpen ? 'bg-accent-200 text-foreground' : ''}`}
                >
                    <MagnifyingGlassIcon className='w-4 h-4' />
                </button>
                <span className='mx-1 h-5 w-px bg-accent-200' />
                <button type='button' title='Smaller text' onClick={() => setFontSize(s => Math.max(11, s - 1))} className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'>
                    <MinusIcon className='w-4 h-4' />
                </button>
                <button type='button' title='Larger text' onClick={() => setFontSize(s => Math.min(22, s + 1))} className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'>
                    <PlusIcon className='w-4 h-4' />
                </button>
                <span className='mx-1 h-5 w-px bg-accent-200' />
                <button type='button' title='Clear' onClick={() => termRef.current?.clear()} className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'>
                    <TrashIcon className='w-4 h-4' />
                </button>
                <button type='button' title='Download log' onClick={downloadLog} className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'>
                    <ArrowDownTrayIcon className='w-4 h-4' />
                </button>
                {onSwitchToGraphical && (
                    <button type='button' title='Screen' onClick={onSwitchToGraphical} className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'>
                        <ComputerDesktopIcon className='w-4 h-4' />
                    </button>
                )}
                <button type='button' title='Reconnect' onClick={() => setReconnectNonce(n => n + 1)} className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'>
                    <ArrowPathIcon className='w-4 h-4' />
                </button>
                <button type='button' title='Fullscreen' onClick={toggleFullscreen} className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'>
                    <ArrowsPointingOutIcon className='w-4 h-4' />
                </button>
            </div>

            {searchOpen && (
                <div className='absolute top-14 right-3 z-30 flex items-center gap-1 p-1 rounded-lg border border-accent-200 bg-primary/95 shadow-lg'>
                    <input
                        autoFocus
                        value={searchQuery}
                        onChange={e => {
                            setSearchQuery(e.target.value)
                            termRef.current?.setSearch(e.target.value, 1)
                        }}
                        onKeyDown={e => {
                            if (e.key === 'Enter') termRef.current?.setSearch(searchQuery, e.shiftKey ? -1 : 1)
                            if (e.key === 'Escape') {
                                setSearchOpen(false)
                                termRef.current?.setSearch('')
                                canvasRef.current?.focus()
                            }
                        }}
                        placeholder='Find'
                        className='h-7 w-56 px-2 rounded bg-background border border-accent-200 text-xs text-foreground placeholder:text-accent-400 focus:outline-none focus:border-foreground'
                    />
                    <button
                        type='button'
                        onClick={() => {
                            setSearchOpen(false)
                            termRef.current?.setSearch('')
                            canvasRef.current?.focus()
                        }}
                        className='inline-flex items-center justify-center h-7 w-7 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 cursor-pointer'
                    >
                        <XMarkIcon className='w-4 h-4' />
                    </button>
                </div>
            )}

            <div className='absolute inset-0 p-2'>
                <canvas
                    ref={canvasRef}
                    tabIndex={0}
                    className='w-full h-full outline-none cursor-text'
                    onFocus={() => termRef.current?.setFocused(true)}
                    onBlur={() => termRef.current?.setFocused(false)}
                    onKeyDown={handleCanvasKeyDown}
                    onContextMenu={e => {
                        e.preventDefault()
                        pasteClipboard()
                    }}
                />
            </div>
        </div>
    )
}
