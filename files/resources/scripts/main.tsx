import '@/assets/css/preflight.css';
import '@/assets/css/tailwind.css';
import '@/lib/i18n';
import React from 'react';
import ReactDOM from 'react-dom/client';



import App from '@/components/App';
import { isChunkLoadError, reloadForNewVersion } from '@/components/elements/RouteErrorBoundary';

// Recover from stale lazy-loaded chunks after a redeploy
window.addEventListener('vite:preloadError', () => {
    reloadForNewVersion()
})
window.addEventListener('unhandledrejection', event => {
    if (isChunkLoadError(event.reason)) reloadForNewVersion()
})


// do not remove the parentheses because they are what lazy-loads these imports
import('@/util/registerCustomYupValidationRules')

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
        <App />
    </React.StrictMode>
)