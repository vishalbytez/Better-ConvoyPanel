import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { php } from '@codemirror/lang-php'
import { python } from '@codemirror/lang-python'
import { sql } from '@codemirror/lang-sql'
import { xml } from '@codemirror/lang-xml'
import { yaml } from '@codemirror/lang-yaml'
import { StreamLanguage } from '@codemirror/language'
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile'
import { nginx } from '@codemirror/legacy-modes/mode/nginx'
import { powerShell } from '@codemirror/legacy-modes/mode/powershell'
import { properties } from '@codemirror/legacy-modes/mode/properties'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { toml } from '@codemirror/legacy-modes/mode/toml'
import { Extension } from '@codemirror/state'

export interface LanguageDescriptor {
    label: string
    extensions: Extension[]
}

export function getLanguageForFile(filename: string): LanguageDescriptor {
    const lower = filename.toLowerCase()

    if (lower === 'dockerfile' || lower.endsWith('.dockerfile')) {
        return { label: 'Dockerfile', extensions: [StreamLanguage.define(dockerFile)] }
    }
    if (lower === 'nginx.conf' || lower.endsWith('.nginx') || lower.includes('sites-available') || lower.includes('sites-enabled')) {
        return { label: 'Nginx', extensions: [StreamLanguage.define(nginx)] }
    }

    const ext = lower.includes('.') ? lower.split('.').pop() || '' : ''

    switch (ext) {
        case 'ts':
            return { label: 'TypeScript', extensions: [javascript({ typescript: true })] }
        case 'tsx':
            return { label: 'TSX', extensions: [javascript({ typescript: true, jsx: true })] }
        case 'js':
        case 'mjs':
        case 'cjs':
            return { label: 'JavaScript', extensions: [javascript()] }
        case 'jsx':
            return { label: 'JSX', extensions: [javascript({ jsx: true })] }
        case 'json':
        case 'jsonc':
            return { label: 'JSON', extensions: [json()] }
        case 'py':
        case 'pyw':
            return { label: 'Python', extensions: [python()] }
        case 'php':
            return { label: 'PHP', extensions: [php()] }
        case 'html':
        case 'htm':
        case 'blade':
            return { label: 'HTML', extensions: [html()] }
        case 'css':
        case 'scss':
        case 'less':
            return { label: 'CSS', extensions: [css()] }
        case 'md':
        case 'mdx':
            return { label: 'Markdown', extensions: [markdown()] }
        case 'sql':
            return { label: 'SQL', extensions: [sql()] }
        case 'xml':
        case 'svg':
        case 'csproj':
        case 'config':
            return { label: 'XML', extensions: [xml()] }
        case 'yml':
        case 'yaml':
            return { label: 'YAML', extensions: [yaml()] }
        case 'sh':
        case 'bash':
        case 'zsh':
        case 'fish':
            return { label: 'Shell', extensions: [StreamLanguage.define(shell)] }
        case 'ps1':
        case 'psm1':
        case 'psd1':
            return { label: 'PowerShell', extensions: [StreamLanguage.define(powerShell)] }
        case 'toml':
            return { label: 'TOML', extensions: [StreamLanguage.define(toml)] }
        case 'conf':
            return { label: 'Nginx / Conf', extensions: [StreamLanguage.define(nginx)] }
        case 'ini':
        case 'env':
        case 'properties':
        case 'cfg':
        case 'service':
            return { label: 'Config / Env', extensions: [StreamLanguage.define(properties)] }
        default:
            return { label: 'Plain Text', extensions: [] }
    }
}
