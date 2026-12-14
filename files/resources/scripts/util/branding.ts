export interface Branding {
    name: string
    logoUrl: string
    websiteUrl: string
}

const DEFAULTS: Branding = {
    name: 'Convoy',
    logoUrl: '/favicon.svg',
    websiteUrl: 'https://convoypanel.com',
}

/** Panel branding injected by app.blade.php (window.ConvoyBranding), editable in Admin → Settings. */
export const getBranding = (): Branding => {
    const raw = (window as any).ConvoyBranding || {}
    return {
        name: raw.name || DEFAULTS.name,
        logoUrl: raw.logo_url || DEFAULTS.logoUrl,
        websiteUrl: raw.website_url || DEFAULTS.websiteUrl,
    }
}

export default getBranding
