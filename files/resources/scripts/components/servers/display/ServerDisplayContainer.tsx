import { getServerOsInfo, ServerOsInfo } from '@/api/server/files'
import DisplayCanvasPane from '@/components/servers/display/DisplayCanvasPane'
import TerminalCanvasPane from '@/components/servers/display/TerminalCanvasPane'
import { ServerContext } from '@/state/server'
import { showNotification } from '@mantine/notifications'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

type DisplayMode = 'novnc' | 'xtermjs'

const cacheKey = (uuid: string) => `convoy:osinfo:v2:${uuid}`

function readCachedOsInfo(uuid: string): ServerOsInfo | null {
    try {
        const raw = sessionStorage.getItem(cacheKey(uuid))
        return raw ? (JSON.parse(raw) as ServerOsInfo) : null
    } catch {
        return null
    }
}

export default function ServerDisplayContainer() {
    const [params, setParams] = useSearchParams()
    const server = ServerContext.useStoreState(state => state.server.data!)
    const uuid = server.uuid

    const explicitMode = params.get('mode') as DisplayMode | null
    const cached = readCachedOsInfo(uuid)

    const [osInfo, setOsInfo] = useState<ServerOsInfo | null>(cached)
    const [mode, setMode] = useState<DisplayMode | null>(
        explicitMode === 'novnc' || explicitMode === 'xtermjs'
            ? explicitMode
            : cached?.default_display ?? null
    )

    useEffect(() => {
        document.title = `Display | ${server.name}`
    }, [server.name])

    useEffect(() => {
        let mounted = true
        const cachedNow = readCachedOsInfo(uuid)
        if (cachedNow) {
            setOsInfo(cachedNow)
            if (!explicitMode) setMode(cachedNow.default_display)
        } else if (!explicitMode) {
            setMode(null)
        }

        getServerOsInfo(uuid)
            .then(info => {
                if (!mounted) return
                try {
                    sessionStorage.setItem(cacheKey(uuid), JSON.stringify(info))
                } catch {}
                setOsInfo(info)
                setMode(curr => curr ?? info.default_display)
            })
            .catch(() => {
                if (!mounted) return
                setMode(curr => curr ?? 'novnc')
            })
        return () => {
            mounted = false
        }
    }, [uuid])

    const switchMode = useCallback(
        (next: DisplayMode) => {
            setMode(next)
            setParams({ mode: next }, { replace: true })
        },
        [setParams]
    )

    const handleAutoFallback = useCallback(() => {
        setMode('novnc')
        setParams({}, { replace: true })
        showNotification({
            message: 'Switched to graphical Display.',
            color: 'blue',
        })
    }, [setParams])

    if (!mode) {
        return (
            <div className='h-screen w-full grid place-items-center bg-black'>
                <div className='h-6 w-6 rounded-full border-2 border-foreground border-t-transparent animate-spin' />
            </div>
        )
    }

    const allowTerminal = osInfo
        ? osInfo.platform === 'linux' && osInfo.serial_available && osInfo.serial_active
        : true

    return (
        <div className='h-screen w-full flex flex-col bg-black overflow-hidden'>
            {mode === 'novnc' ? (
                <DisplayCanvasPane
                    uuid={uuid}
                    serverName={server.name}
                    onSwitchToTerminal={
                        allowTerminal ? () => switchMode('xtermjs') : undefined
                    }
                />
            ) : (
                <TerminalCanvasPane
                    uuid={uuid}
                    serverName={server.name}
                    onSwitchToGraphical={() => switchMode('novnc')}
                    onAutoFallback={handleAutoFallback}
                />
            )}
        </div>
    )
}
