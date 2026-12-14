// Google invisible reCAPTCHA (v2) helper for the auth screens.
// Config is injected by app.blade.php as window.ConvoyRecaptcha.

interface RecaptchaConfig {
    enabled: boolean
    site_key: string
}

declare global {
    interface Window {
        ConvoyRecaptcha?: RecaptchaConfig
        grecaptcha?: any
        __convoyRecaptchaOnload?: () => void
    }
}

export const getRecaptchaConfig = (): RecaptchaConfig => ({
    enabled: Boolean(window.ConvoyRecaptcha?.enabled),
    site_key: window.ConvoyRecaptcha?.site_key || '',
})

export const isRecaptchaEnabled = () => {
    const c = getRecaptchaConfig()
    return c.enabled && !!c.site_key
}

let loader: Promise<void> | null = null
let widgetId: number | null = null
let pending: { resolve: (t: string) => void; reject: (e: Error) => void } | null = null

const loadScript = (): Promise<void> => {
    if (loader) return loader
    loader = new Promise((resolve, reject) => {
        if (window.grecaptcha?.render) return resolve()
        window.__convoyRecaptchaOnload = () => resolve()
        const s = document.createElement('script')
        s.src = 'https://www.google.com/recaptcha/api.js?onload=__convoyRecaptchaOnload&render=explicit'
        s.async = true
        s.defer = true
        s.onerror = () => {
            loader = null
            reject(new Error('Could not load reCAPTCHA. Check your connection and try again.'))
        }
        document.head.appendChild(s)
    })
    return loader
}

const ensureWidget = async () => {
    await loadScript()
    if (widgetId !== null && document.getElementById('convoy-recaptcha')) return

    let el = document.getElementById('convoy-recaptcha')
    if (!el) {
        el = document.createElement('div')
        el.id = 'convoy-recaptcha'
        document.body.appendChild(el)
    }

    widgetId = window.grecaptcha.render(el, {
        sitekey: getRecaptchaConfig().site_key,
        size: 'invisible',
        badge: 'bottomright',
        callback: (token: string) => {
            pending?.resolve(token)
            pending = null
        },
        'expired-callback': () => {
            pending?.reject(new Error('reCAPTCHA expired. Please try again.'))
            pending = null
        },
        'error-callback': () => {
            pending?.reject(new Error('reCAPTCHA failed to verify. Please try again.'))
            pending = null
        },
    })
}

/** Preload the script so the badge shows and the first submit is fast. */
export const preloadRecaptcha = () => {
    if (isRecaptchaEnabled()) ensureWidget().catch(() => {})
}

/** Returns a fresh token, or null when reCAPTCHA is disabled. */
export const getRecaptchaToken = async (): Promise<string | null> => {
    if (!isRecaptchaEnabled()) return null
    await ensureWidget()

    return new Promise<string>((resolve, reject) => {
        pending = { resolve, reject }
        try {
            window.grecaptcha.reset(widgetId)
            window.grecaptcha.execute(widgetId)
        } catch (e) {
            pending = null
            reject(e as Error)
        }
    })
}
