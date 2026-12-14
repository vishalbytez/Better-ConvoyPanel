import { Action, action } from 'easy-peasy'

export type ThemeMode = 'dark' | 'light' | 'rainysky'

export interface SiteSettings {
    theme: ThemeMode
    version: string
}

export interface SettingsStore {
    data?: SiteSettings
    setSettings: Action<SettingsStore, SiteSettings>
    setTheme: Action<SettingsStore, ThemeMode>
}

const settings: SettingsStore = {
    data: undefined,
    setSettings: action((state, payload) => {
        state.data = payload
    }),
    setTheme: action((state, payload) => {
        localStorage.setItem('theme', payload)
        // @ts-expect-error: version should be initialized by the time setTheme is called
        state.data = {
            ...state.data,
            ...{ theme: payload },
        }
    }),
}

export default settings
