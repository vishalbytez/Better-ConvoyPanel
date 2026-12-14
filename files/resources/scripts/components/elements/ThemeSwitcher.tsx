import { useStoreActions, useStoreState } from '@/state'
import { ThemeMode } from '@/state/settings'
import { MoonIcon, SunIcon } from '@heroicons/react/24/outline'

interface ThemeSwitcherProps {
    compact?: boolean
}

const OPTIONS: { id: ThemeMode; label: string; icon: typeof SunIcon }[] = [
    { id: 'light', label: 'Light', icon: SunIcon },
    { id: 'dark', label: 'Dark', icon: MoonIcon },
]

const ThemeSwitcher = ({ compact = false }: ThemeSwitcherProps) => {
    const theme = useStoreState(state => state.settings.data?.theme ?? 'light')
    const setTheme = useStoreActions(actions => actions.settings.setTheme)

    return (
        <div
            className={`grid grid-cols-2 gap-1 p-1 rounded border border-accent-200 bg-accent-100 ${
                compact ? '' : 'w-full'
            }`}
            role='group'
            aria-label='Theme selector'
        >
            {OPTIONS.map(opt => {
                const Icon = opt.icon
                const active = theme === opt.id
                const activeStyles =
                    active
                        ? 'bg-foreground text-background'
                        : 'text-accent-500 hover:text-foreground bg-transparent'

                return (
                    <button
                        key={opt.id}
                        type='button'
                        onClick={() => setTheme(opt.id)}
                        title={opt.label}
                        className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${activeStyles}`}
                    >
                        <Icon className='w-3.5 h-3.5 shrink-0' />
                        {!compact && <span className='truncate'>{opt.label}</span>}
                    </button>
                )
            })}
        </div>
    )
}

export default ThemeSwitcher
