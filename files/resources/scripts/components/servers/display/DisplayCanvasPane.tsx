import createConsoleSession from '@/api/server/createConsoleSession'
import {
    DisplayStats,
    QualityPreset,
    ConvoyRfbClient,
} from '@/components/servers/display/engine/ConvoyRfbClient'
import { eventToKeySym } from '@/components/servers/display/engine/keySyms'
import { showNotification } from '@mantine/notifications'
import {
    ArrowsPointingOutIcon,
    ArrowPathIcon,
    ClipboardIcon,
    CommandLineIcon,
    KeyIcon,
} from '@heroicons/react/24/outline'
import { useCallback, useEffect, useRef, useState } from 'react'

interface Props {
    uuid: string
    serverName: string
    onSwitchToTerminal?: () => void
}

type ConnStatus = 'connecting' | 'connected' | 'disconnected' | 'error'

function fallbackCopy(text: string): boolean {
    try {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.focus()
        ta.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(ta)
        return ok
    } catch {
        return false
    }
}

export default function DisplayCanvasPane({
    uuid,
    serverName,
    onSwitchToTerminal,
}: Props) {
    const wrapperRef = useRef<HTMLDivElement | null>(null)
    const viewportRef = useRef<HTMLDivElement | null>(null)
    const canvasRef = useRef<HTMLCanvasElement | null>(null)
    const clientRef = useRef<ConvoyRfbClient | null>(null)
    const pointerInsideRef = useRef<boolean>(false)
    const remoteClipboardRef = useRef<string>('')
    const copyPendingRef = useRef<boolean>(false)

    const [status, setStatus] = useState<ConnStatus>('connecting')
    const [firstFrame, setFirstFrame] = useState<boolean>(false)
    const [scaleFit, setScaleFit] = useState<boolean>(true)
    const [preset, setPreset] = useState<QualityPreset>('ultra')
    const [cursorUrl, setCursorUrl] = useState<string | null>(null)
    const [stats, setStats] = useState<DisplayStats | null>(null)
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

    const sendClipboard = useCallback(async () => {
        const client = clientRef.current
        if (!client) return
        try {
            const text = await navigator.clipboard.readText()
            if (!text) return
            client.sendClipboardText(text)
            canvasRef.current?.focus()
            showNotification({ message: 'Pasted to display.', color: 'teal' })
        } catch {
            showNotification({
                message: 'Clipboard read blocked by browser.',
                color: 'red',
            })
        }
    }, [])

    const handleCopyShortcut = useCallback(() => {
        const client = clientRef.current
        if (!client) return
        // Forward Ctrl+Shift+C to guest (Linux terminals) and sync any VM clipboard update to host clipboard
        copyPendingRef.current = true
        client.releaseModifiers()
        client.sendKey(0xffe3, true) // Control_L
        client.sendKey(0xffe1, true) // Shift_L
        client.sendKey(0x43, true) // 'C'
        client.sendKey(0x43, false)
        client.sendKey(0xffe1, false)
        client.sendKey(0xffe3, false)

        window.setTimeout(async () => {
            if (remoteClipboardRef.current) {
                try {
                    await navigator.clipboard.writeText(remoteClipboardRef.current)
                } catch {
                    fallbackCopy(remoteClipboardRef.current)
                }
            }
            copyPendingRef.current = false
        }, 180)
    }, [])

    // Capture Ctrl+Shift+C and Ctrl+Shift+V cleanly before browser DevTools
    useEffect(() => {
        const onWindowKeyDown = (ev: KeyboardEvent) => {
            const host = wrapperRef.current
            if (!host) return
            const active = document.activeElement
            const isFocused = Boolean(active && host.contains(active))
            if (!isFocused && !pointerInsideRef.current) return

            const key = ev.key.toLowerCase()
            if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && (ev.code === 'KeyV' || key === 'v')) {
                ev.preventDefault()
                ev.stopPropagation()
                ev.stopImmediatePropagation()
                sendClipboard()
                return
            }
            if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && (ev.code === 'KeyC' || key === 'c')) {
                ev.preventDefault()
                ev.stopPropagation()
                ev.stopImmediatePropagation()
                handleCopyShortcut()
            }
        }

        window.addEventListener('keydown', onWindowKeyDown, { capture: true })
        return () =>
            window.removeEventListener('keydown', onWindowKeyDown, {
                capture: true,
            })
    }, [sendClipboard, handleCopyShortcut])

    useEffect(() => {
        clientRef.current?.setQualityPreset(preset)
    }, [preset])

    useEffect(() => {
        let disposed = false
        const canvas = canvasRef.current
        if (!canvas) return

        setStatus('connecting')
        setFirstFrame(false)

        const connect = async () => {
            try {
                const creds = await createConsoleSession(uuid, 'novnc')
                if (disposed) return

                let wsUrl: string
                let password: string | undefined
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
                    password = creds.ticket
                }

                const client = new ConvoyRfbClient(wsUrl, canvas, {
                    password,
                    preset,
                    callbacks: {
                        onFirstFrame: () => {
                            if (!disposed) setFirstFrame(true)
                        },
                        onConnect: () => {
                            if (disposed) return
                            setStatus('connected')
                            canvas.focus()
                            if (viewportRef.current) {
                                client.requestGuestResolution(
                                    viewportRef.current.clientWidth,
                                    viewportRef.current.clientHeight
                                )
                            }
                        },
                        onDisconnect: () => {
                            if (!disposed) setStatus('disconnected')
                        },
                        onCursor: (url, hx, hy) => {
                            if (!disposed) {
                                setCursorUrl(`url(${url}) ${hx} ${hy}, default`)
                            }
                        },
                        onClipboard: async text => {
                            remoteClipboardRef.current = text
                            try {
                                await navigator.clipboard.writeText(text)
                                if (copyPendingRef.current) {
                                    showNotification({ message: 'Copied from display.', color: 'teal' })
                                }
                            } catch {
                                fallbackCopy(text)
                            }
                        },
                        onStats: st => {
                            if (!disposed) setStats(st)
                        },
                    },
                })
                clientRef.current = client
            } catch {
                if (!disposed) setStatus('error')
            }
        }

        connect()

        const ro = new ResizeObserver(() => {
            if (viewportRef.current && scaleFit) {
                clientRef.current?.requestGuestResolution(
                    viewportRef.current.clientWidth,
                    viewportRef.current.clientHeight
                )
            }
        })
        if (viewportRef.current) ro.observe(viewportRef.current)

        return () => {
            disposed = true
            ro.disconnect()
            clientRef.current?.disconnect()
            clientRef.current = null
        }
    }, [uuid, reconnectNonce])

    const mapPointer = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current
        if (!canvas || !canvas.width || !canvas.height) return { x: 0, y: 0 }
        const rect = canvas.getBoundingClientRect()
        const x = ((e.clientX - rect.left) / rect.width) * canvas.width
        const y = ((e.clientY - rect.top) / rect.height) * canvas.height
        return { x, y }
    }

    const toButtonMask = (buttons: number) => {
        let mask = 0
        if (buttons & 1) mask |= 1
        if (buttons & 4) mask |= 2
        if (buttons & 2) mask |= 4
        return mask
    }

    const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
        e.preventDefault()
        const client = clientRef.current
        if (!client) return
        const { x, y } = mapPointer(e)
        const base = toButtonMask(e.buttons)
        const bit = e.deltaY < 0 ? 8 : 16
        client.sendPointer(x, y, base | bit)
        client.sendPointer(x, y, base)
    }

    const handleKey = (e: React.KeyboardEvent<HTMLCanvasElement>, down: boolean) => {
        const key = e.key.toLowerCase()
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.code === 'KeyV' || key === 'v' || e.code === 'KeyC' || key === 'c')) {
            e.preventDefault()
            e.stopPropagation()
            return
        }
        const ks = eventToKeySym(e.nativeEvent)
        if (ks !== null) {
            e.preventDefault()
            e.stopPropagation()
            clientRef.current?.sendKey(ks, down)
        }
    }

    const toggleFullscreen = () => {
        if (!wrapperRef.current) return
        if (!document.fullscreenElement) {
            wrapperRef.current.requestFullscreen().catch(() => {})
        } else {
            document.exitFullscreen().catch(() => {})
        }
    }

    return (
        <div
            ref={wrapperRef}
            onMouseEnter={() => { pointerInsideRef.current = true }}
            onMouseLeave={() => { pointerInsideRef.current = false; if (!barHoverRef.current) setShowBar(false) }}
            onMouseMove={onSurfaceMove}
            title={stats && stats.width ? `${stats.width}×${stats.height} · ${stats.fps} fps` : undefined}
            className='relative flex-1 w-full h-full bg-black overflow-hidden'
        >
            {(status !== 'connected' || !firstFrame) && (
                <div className={`absolute top-0 inset-x-0 h-0.5 z-40 ${status === 'disconnected' || status === 'error' ? 'bg-rose-500' : 'bg-foreground animate-pulse'}`} />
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
                <button type='button' title='Paste (Ctrl+Shift+V)' onClick={sendClipboard} className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'>
                    <ClipboardIcon className='w-4 h-4' />
                </button>
                <button
                    type='button'
                    title='Ctrl+Alt+Del'
                    onClick={() => { clientRef.current?.sendCtrlAltDel(); canvasRef.current?.focus() }}
                    className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'
                >
                    <KeyIcon className='w-4 h-4' />
                </button>
                <button
                    type='button'
                    title={scaleFit ? 'Actual size' : 'Fit to window'}
                    onClick={() => setScaleFit(s => !s)}
                    className={`inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer ${scaleFit ? 'bg-accent-200 text-foreground' : ''}`}
                >
                    <ArrowsPointingOutIcon className='w-4 h-4 rotate-45' />
                </button>
                {onSwitchToTerminal && (
                    <button type='button' title='Terminal' onClick={onSwitchToTerminal} className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'>
                        <CommandLineIcon className='w-4 h-4' />
                    </button>
                )}
                <span className='mx-1 h-5 w-px bg-accent-200' />
                <button type='button' title='Reconnect' onClick={() => setReconnectNonce(n => n + 1)} className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'>
                    <ArrowPathIcon className='w-4 h-4' />
                </button>
                <button type='button' title='Fullscreen' onClick={toggleFullscreen} className='inline-flex items-center justify-center h-8 w-8 rounded bg-transparent border-0 text-accent-500 hover:text-foreground hover:bg-accent-100 transition-colors cursor-pointer'>
                    <ArrowsPointingOutIcon className='w-4 h-4' />
                </button>
            </div>

            <div
                ref={viewportRef}
                className={`absolute inset-0 flex items-center justify-center ${scaleFit ? 'overflow-hidden' : 'overflow-auto'}`}
            >
                <canvas
                    ref={canvasRef}
                    tabIndex={0}
                    style={{ cursor: cursorUrl || 'default' }}
                    className={`outline-none select-none ${scaleFit ? 'max-w-full max-h-full w-auto h-auto object-contain' : ''}`}
                    onContextMenu={e => e.preventDefault()}
                    onMouseMove={e => {
                        const { x, y } = mapPointer(e)
                        clientRef.current?.sendPointer(x, y, toButtonMask(e.buttons))
                    }}
                    onMouseDown={e => {
                        canvasRef.current?.focus()
                        const { x, y } = mapPointer(e)
                        clientRef.current?.sendPointer(x, y, toButtonMask(e.buttons))
                    }}
                    onMouseUp={e => {
                        const { x, y } = mapPointer(e)
                        clientRef.current?.sendPointer(x, y, toButtonMask(e.buttons))
                    }}
                    onWheel={handleWheel}
                    onKeyDown={e => handleKey(e, true)}
                    onKeyUp={e => handleKey(e, false)}
                />
            </div>

            {status === 'connecting' && !firstFrame && (
                <div className='absolute inset-0 z-10 pointer-events-none flex items-center justify-center'>
                    <div className='h-6 w-6 rounded-full border-2 border-foreground border-t-transparent animate-spin' />
                </div>
            )}

            {(status === 'disconnected' || status === 'error') && (
                <div className='absolute inset-0 z-20 flex items-center justify-center bg-black/70'>
                    <button
                        type='button'
                        onClick={() => setReconnectNonce(n => n + 1)}
                        className='inline-flex items-center gap-2 h-9 px-4 rounded-md bg-foreground hover:opacity-80 text-background text-sm font-medium'
                    >
                        <ArrowPathIcon className='w-4 h-4' />
                        Reconnect
                    </button>
                </div>
            )}
        </div>
    )
}
