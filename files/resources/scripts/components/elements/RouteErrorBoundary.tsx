import { useRouteError } from 'react-router-dom'

const RELOAD_KEY = 'convoy:chunk-reload-at'

export const isChunkLoadError = (error: unknown): boolean => {
    const message =
        error instanceof Error
            ? `${error.name} ${error.message}`
            : typeof error === 'string'
            ? error
            : ''

    return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk [\w-]+ failed|is not a valid JavaScript MIME type/i.test(
        message
    )
}

/**
 * Reload the page once to pick up the latest build. Guarded so that a
 * genuinely broken deployment can't cause an infinite reload loop.
 */
export const reloadForNewVersion = (): boolean => {
    try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0)
        if (Date.now() - last < 15000) return false
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
    } catch {
        // sessionStorage unavailable; still try a single reload
    }
    window.location.reload()
    return true
}

const RouteErrorBoundary = () => {
    const error = useRouteError()
    const chunkError = isChunkLoadError(error)

    if (chunkError && reloadForNewVersion()) {
        return (
            <div className='grid place-items-center min-h-screen bg-background text-foreground'>
                <p className='text-sm text-accent-500'>Updating to the latest version…</p>
            </div>
        )
    }

    return (
        <div className='grid place-items-center min-h-screen bg-background text-foreground p-6'>
            <div className='max-w-md text-center space-y-3'>
                <h1 className='text-xl font-semibold'>
                    {chunkError ? 'A new version is available' : 'Something went wrong'}
                </h1>
                <p className='text-sm text-accent-500'>
                    {chunkError
                        ? 'The panel was updated while this page was open. Reload to continue.'
                        : 'An unexpected error occurred while loading this page.'}
                </p>
                <button
                    type='button'
                    onClick={() => window.location.reload()}
                    className='px-4 py-2 rounded-md bg-foreground text-background text-sm font-medium cursor-pointer border-0'
                >
                    Reload page
                </button>
            </div>
        </div>
    )
}

export default RouteErrorBoundary
