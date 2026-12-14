export interface Cell {
    ch: string
    fg: string
    bg: string
    bold: boolean
    dim: boolean
    italic: boolean
    underline: boolean
    inverse: boolean
}

const DEFAULT_FG = '#e2e8f0'
const DEFAULT_BG = '#090d16'
const CURSOR_COLOR = '#38bdf8'
const SELECTION_BG = 'rgba(56, 189, 248, 0.34)'

const ANSI_16 = [
    '#0f172a', '#f87171', '#4ade80', '#facc15', '#60a5fa', '#c084fc', '#38bdf8', '#e2e8f0',
    '#475569', '#fca5a5', '#86efac', '#fde047', '#93c5fd', '#d8b4fe', '#7dd3fc', '#ffffff',
]

function color256(n: number): string {
    if (n < 16) return ANSI_16[n] || DEFAULT_FG
    if (n >= 232) {
        const v = 8 + (n - 232) * 10
        return `rgb(${v},${v},${v})`
    }
    const idx = n - 16
    const r = Math.floor(idx / 36)
    const g = Math.floor((idx % 36) / 6)
    const b = idx % 6
    const scale = (v: number) => (v === 0 ? 0 : 55 + v * 40)
    return `rgb(${scale(r)},${scale(g)},${scale(b)})`
}

function makeCell(ch = ' ', style?: Partial<Cell>): Cell {
    return {
        ch,
        fg: style?.fg ?? DEFAULT_FG,
        bg: style?.bg ?? DEFAULT_BG,
        bold: style?.bold ?? false,
        dim: style?.dim ?? false,
        italic: style?.italic ?? false,
        underline: style?.underline ?? false,
        inverse: style?.inverse ?? false,
    }
}

export class ConvoyTerminal {
    private canvas: HTMLCanvasElement
    private ctx: CanvasRenderingContext2D
    public cols = 80
    public rows = 24
    private fontSize = 14
    private charW = 8.4
    private charH = 18

    private primaryGrid: Cell[][] = []
    private altGrid: Cell[][] = []
    private usingAlt = false
    private scrollback: Cell[][] = []
    private maxScrollback = 5000
    private scrollOffset = 0 // 0 = bottom (live)

    private cx = 0
    private cy = 0
    private savedCx = 0
    private savedCy = 0
    private wrapPending = false
    private scrollTop = 0
    private scrollBottom = 23

    private curStyle: Partial<Cell> = {
        fg: DEFAULT_FG,
        bg: DEFAULT_BG,
        bold: false,
        dim: false,
        italic: false,
        underline: false,
        inverse: false,
    }

    public appCursorKeys = false
    public bracketedPaste = false
    private cursorVisible = true
    private blinkOn = true
    private focused = true

    // Parser state
    private parseState: 'ground' | 'esc' | 'csi' | 'osc' | 'oscEsc' | 'charset' = 'ground'
    private csiBuf = ''
    private utf8Decoder = new TextDecoder('utf-8', { fatal: false })

    // Selection (global line index across scrollback + screen)
    private selStart: { line: number; col: number } | null = null
    private selEnd: { line: number; col: number } | null = null
    private dragging = false
    private searchTerm = ''

    private rafPending = false
    private blinkTimer: number | undefined
    private onDataCb?: (s: string) => void
    private onResizeCb?: (cols: number, rows: number) => void

    constructor(
        canvas: HTMLCanvasElement,
        opts: {
            fontSize?: number
            onData?: (s: string) => void
            onResize?: (cols: number, rows: number) => void
        } = {}
    ) {
        this.canvas = canvas
        const ctx = canvas.getContext('2d', { alpha: false })
        if (!ctx) throw new Error('2D canvas unavailable')
        this.ctx = ctx
        this.fontSize = opts.fontSize ?? 14
        this.onDataCb = opts.onData
        this.onResizeCb = opts.onResize

        this.measureFont()
        this.initGrids(this.cols, this.rows)
        this.fitToContainer()

        this.blinkTimer = window.setInterval(() => {
            this.blinkOn = !this.blinkOn
            this.scheduleRender()
        }, 530)

        this.attachPointerEvents()
    }

    private get grid(): Cell[][] {
        return this.usingAlt ? this.altGrid : this.primaryGrid
    }

    private emptyLine(cols = this.cols): Cell[] {
        const line: Cell[] = new Array(cols)
        for (let i = 0; i < cols; i++) line[i] = makeCell(' ', { bg: this.curStyle.bg })
        return line
    }

    private initGrids(cols: number, rows: number): void {
        this.primaryGrid = Array.from({ length: rows }, () => this.emptyLine(cols))
        this.altGrid = Array.from({ length: rows }, () => this.emptyLine(cols))
        this.scrollTop = 0
        this.scrollBottom = rows - 1
    }

    private measureFont(): void {
        this.ctx.font = `${this.fontSize}px "JetBrains Mono", "Fira Code", "Cascadia Code", Menlo, Monaco, Consolas, monospace`
        const metrics = this.ctx.measureText('MMMMMMMMMM')
        this.charW = Math.max(6, metrics.width / 10)
        this.charH = Math.ceil(this.fontSize * 1.35)
    }

    setFontSize(size: number): void {
        this.fontSize = Math.max(11, Math.min(22, size))
        this.measureFont()
        this.fitToContainer()
    }

    setFocused(f: boolean): void {
        this.focused = f
        this.scheduleRender()
    }

    fitToContainer(): void {
        const parent = this.canvas.parentElement
        if (!parent) return
        const w = Math.max(120, parent.clientWidth)
        const h = Math.max(120, parent.clientHeight)
        const dpr = window.devicePixelRatio || 1

        this.canvas.width = Math.floor(w * dpr)
        this.canvas.height = Math.floor(h * dpr)
        this.canvas.style.width = `${w}px`
        this.canvas.style.height = `${h}px`

        const nextCols = Math.max(20, Math.floor((w - 8) / this.charW))
        const nextRows = Math.max(6, Math.floor((h - 8) / this.charH))
        if (nextCols !== this.cols || nextRows !== this.rows) {
            this.resizeGrid(nextCols, nextRows)
            this.onResizeCb?.(nextCols, nextRows)
        }
        this.scheduleRender()
    }

    private resizeGrid(newCols: number, newRows: number): void {
        const resizeOne = (old: Cell[][]) => {
            const out: Cell[][] = []
            for (let r = 0; r < newRows; r++) {
                const row = old[r] ? old[r].slice(0, newCols) : []
                while (row.length < newCols) row.push(makeCell())
                out.push(row)
            }
            return out
        }
        this.primaryGrid = resizeOne(this.primaryGrid)
        this.altGrid = resizeOne(this.altGrid)
        this.cols = newCols
        this.rows = newRows
        this.cx = Math.min(this.cx, newCols - 1)
        this.cy = Math.min(this.cy, newRows - 1)
        this.scrollTop = 0
        this.scrollBottom = newRows - 1
        this.wrapPending = false
    }

    clear(): void {
        this.scrollback = []
        this.scrollOffset = 0
        this.primaryGrid = Array.from({ length: this.rows }, () => this.emptyLine())
        this.cx = 0
        this.cy = 0
        this.selStart = null
        this.selEnd = null
        this.scheduleRender()
    }

    write(data: Uint8Array | string): void {
        const text =
            typeof data === 'string'
                ? data
                : this.utf8Decoder.decode(data, { stream: true })
        for (let i = 0; i < text.length; i++) {
            this.processChar(text[i])
        }
        this.scheduleRender()
    }

    writeln(text: string): void {
        this.write(text + '\r\n')
    }

    setSearch(query: string, jumpDir: 1 | -1 = 1): number {
        this.searchTerm = query.trim().toLowerCase()
        if (!this.searchTerm) {
            this.scheduleRender()
            return 0
        }
        const total = this.getTotalLines()
        const matches: number[] = []
        for (let i = 0; i < total; i++) {
            const txt = this.getLineText(i).toLowerCase()
            if (txt.includes(this.searchTerm)) matches.push(i)
        }
        if (matches.length > 0) {
            const targetLine = jumpDir > 0 ? matches[matches.length - 1] : matches[0]
            const topVis = Math.max(0, Math.min(this.scrollback.length, targetLine - Math.floor(this.rows / 2)))
            this.scrollOffset = Math.max(0, this.scrollback.length - topVis)
        }
        this.scheduleRender()
        return matches.length
    }

    hasSelection(): boolean {
        if (!this.selStart || !this.selEnd) return false
        return (
            this.selStart.line !== this.selEnd.line ||
            this.selStart.col !== this.selEnd.col
        )
    }

    getSelection(): string {
        if (!this.hasSelection() || !this.selStart || !this.selEnd) return ''
        let a = this.selStart
        let b = this.selEnd
        if (a.line > b.line || (a.line === b.line && a.col > b.col)) {
            ;[a, b] = [b, a]
        }
        const lines: string[] = []
        for (let l = a.line; l <= b.line; l++) {
            const line = this.getGlobalLine(l)
            if (!line) continue
            const startCol = l === a.line ? a.col : 0
            const endCol = l === b.line ? b.col : line.length
            lines.push(
                line
                    .slice(startCol, endCol)
                    .map(c => c.ch)
                    .join('')
                    .replace(/\s+$/, '')
            )
        }
        return lines.join('\n')
    }

    encodeKeyEvent(ev: KeyboardEvent): string | null {
        if (ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey) {
            if (ev.key.length === 1) {
                const code = ev.key.toUpperCase().charCodeAt(0)
                if (code >= 65 && code <= 90) return String.fromCharCode(code - 64)
                if (ev.key === '[') return '\x1b'
                if (ev.key === '\\') return '\x1c'
                if (ev.key === ']') return '\x1d'
            }
        }
        if (ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.key.length === 1) {
            return '\x1b' + ev.key
        }

        const app = this.appCursorKeys
        switch (ev.key) {
            case 'Enter': return '\r'
            case 'Backspace': return '\x7f'
            case 'Tab': return ev.shiftKey ? '\x1b[Z' : '\t'
            case 'Escape': return '\x1b'
            case 'ArrowUp': return app ? '\x1bOA' : '\x1b[A'
            case 'ArrowDown': return app ? '\x1bOB' : '\x1b[B'
            case 'ArrowRight': return app ? '\x1bOC' : '\x1b[C'
            case 'ArrowLeft': return app ? '\x1bOD' : '\x1b[D'
            case 'Home': return app ? '\x1bOH' : '\x1b[H'
            case 'End': return app ? '\x1bOF' : '\x1b[F'
            case 'Insert': return '\x1b[2~'
            case 'Delete': return '\x1b[3~'
            case 'PageUp': return '\x1b[5~'
            case 'PageDown': return '\x1b[6~'
            case 'F1': return '\x1bOP'
            case 'F2': return '\x1bOQ'
            case 'F3': return '\x1bOR'
            case 'F4': return '\x1bOS'
            case 'F5': return '\x1b[15~'
            case 'F6': return '\x1b[17~'
            case 'F7': return '\x1b[18~'
            case 'F8': return '\x1b[19~'
            case 'F9': return '\x1b[20~'
            case 'F10': return '\x1b[21~'
            case 'F11': return '\x1b[23~'
            case 'F12': return '\x1b[24~'
        }

        if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key.length === 1) {
            return ev.key
        }
        return null
    }

    dispose(): void {
        if (this.blinkTimer) clearInterval(this.blinkTimer)
    }

    private processChar(ch: string): void {
        const code = ch.charCodeAt(0)
        if (this.parseState === 'ground') {
            if (code === 0x1b) {
                this.parseState = 'esc'
                return
            }
            if (code === 0x0d) {
                this.cx = 0
                this.wrapPending = false
                return
            }
            if (code === 0x0a || code === 0x0b || code === 0x0c) {
                this.lineFeed()
                return
            }
            if (code === 0x08) {
                if (this.wrapPending) this.wrapPending = false
                else if (this.cx > 0) this.cx--
                return
            }
            if (code === 0x09) {
                this.wrapPending = false
                this.cx = Math.min(this.cols - 1, (Math.floor(this.cx / 8) + 1) * 8)
                return
            }
            if (code < 0x20 || code === 0x7f) return

            if (this.wrapPending) {
                this.cx = 0
                this.lineFeed()
                this.wrapPending = false
            }
            this.grid[this.cy][this.cx] = makeCell(ch, this.curStyle)
            if (this.cx >= this.cols - 1) {
                this.wrapPending = true
            } else {
                this.cx++
            }
            this.scrollOffset = 0
            return
        }

        if (this.parseState === 'esc') {
            if (ch === '[') {
                this.parseState = 'csi'
                this.csiBuf = ''
            } else if (ch === ']') {
                this.parseState = 'osc'
            } else if (ch === '(' || ch === ')' || ch === '*' || ch === '+') {
                this.parseState = 'charset'
            } else {
                if (ch === 'D') this.lineFeed()
                else if (ch === 'E') { this.cx = 0; this.lineFeed() }
                else if (ch === 'M') this.reverseIndex()
                else if (ch === '7') { this.savedCx = this.cx; this.savedCy = this.cy }
                else if (ch === '8') { this.cx = this.savedCx; this.cy = this.savedCy; this.wrapPending = false }
                else if (ch === '=') { this.appCursorKeys = true }
                else if (ch === '>') { this.appCursorKeys = false }
                else if (ch === 'c') { this.clear() }
                this.parseState = 'ground'
            }
            return
        }

        if (this.parseState === 'charset') {
            this.parseState = 'ground'
            return
        }

        if (this.parseState === 'osc') {
            if (code === 0x07) {
                this.parseState = 'ground'
            } else if (code === 0x1b) {
                this.parseState = 'oscEsc'
            }
            return
        }

        if (this.parseState === 'oscEsc') {
            this.parseState = 'ground'
            return
        }

        if (this.parseState === 'csi') {
            if (code >= 0x40 && code <= 0x7e) {
                this.execCsi(this.csiBuf, ch)
                this.parseState = 'ground'
            } else {
                this.csiBuf += ch
                if (this.csiBuf.length > 128) this.parseState = 'ground'
            }
        }
    }

    private lineFeed(): void {
        if (this.cy === this.scrollBottom) {
            this.scrollUp(1)
        } else if (this.cy < this.rows - 1) {
            this.cy++
        }
    }

    private reverseIndex(): void {
        if (this.cy === this.scrollTop) {
            this.scrollDown(1)
        } else if (this.cy > 0) {
            this.cy--
        }
    }

    private scrollUp(n: number): void {
        for (let i = 0; i < n; i++) {
            const removed = this.grid.splice(this.scrollTop, 1)[0]
            if (!this.usingAlt && this.scrollTop === 0 && removed) {
                this.scrollback.push(removed)
                if (this.scrollback.length > this.maxScrollback) {
                    this.scrollback.shift()
                }
            }
            this.grid.splice(this.scrollBottom, 0, this.emptyLine())
        }
    }

    private scrollDown(n: number): void {
        for (let i = 0; i < n; i++) {
            this.grid.splice(this.scrollBottom, 1)
            this.grid.splice(this.scrollTop, 0, this.emptyLine())
        }
    }

    private execCsi(raw: string, final: string): void {
        const isPrivate = raw.startsWith('?')
        const clean = isPrivate ? raw.slice(1) : raw
        const params = clean === '' ? [] : clean.split(';').map(s => (s === '' ? 0 : parseInt(s, 10) || 0))
        const p0 = (def = 1) => (params[0] && params[0] > 0 ? params[0] : def)

        if (isPrivate) {
            if (final === 'h' || final === 'l') {
                const enable = final === 'h'
                for (const p of params) {
                    if (p === 1) this.appCursorKeys = enable
                    else if (p === 25) this.cursorVisible = enable
                    else if (p === 2004) this.bracketedPaste = enable
                    else if (p === 1049 || p === 47 || p === 1047) {
                        if (enable && !this.usingAlt) {
                            this.savedCx = this.cx
                            this.savedCy = this.cy
                            this.usingAlt = true
                            this.altGrid = Array.from({ length: this.rows }, () => this.emptyLine())
                            this.cx = 0
                            this.cy = 0
                            this.scrollOffset = 0
                        } else if (!enable && this.usingAlt) {
                            this.usingAlt = false
                            this.cx = Math.min(this.cols - 1, this.savedCx)
                            this.cy = Math.min(this.rows - 1, this.savedCy)
                        }
                    }
                }
            }
            return
        }

        switch (final) {
            case 'A': this.cy = Math.max(0, this.cy - p0()); this.wrapPending = false; break
            case 'B': case 'e': this.cy = Math.min(this.rows - 1, this.cy + p0()); this.wrapPending = false; break
            case 'C': case 'a': this.cx = Math.min(this.cols - 1, this.cx + p0()); this.wrapPending = false; break
            case 'D': this.cx = Math.max(0, this.cx - p0()); this.wrapPending = false; break
            case 'E': this.cy = Math.min(this.rows - 1, this.cy + p0()); this.cx = 0; this.wrapPending = false; break
            case 'F': this.cy = Math.max(0, this.cy - p0()); this.cx = 0; this.wrapPending = false; break
            case 'G': case '`': this.cx = Math.max(0, Math.min(this.cols - 1, p0() - 1)); this.wrapPending = false; break
            case 'd': this.cy = Math.max(0, Math.min(this.rows - 1, p0() - 1)); this.wrapPending = false; break
            case 'H': case 'f': {
                const r = (params[0] || 1) - 1
                const c = (params[1] || 1) - 1
                this.cy = Math.max(0, Math.min(this.rows - 1, r))
                this.cx = Math.max(0, Math.min(this.cols - 1, c))
                this.wrapPending = false
                break
            }
            case 'J': {
                const mode = params[0] || 0
                if (mode === 0) {
                    for (let c = this.cx; c < this.cols; c++) this.grid[this.cy][c] = makeCell(' ', { bg: this.curStyle.bg })
                    for (let r = this.cy + 1; r < this.rows; r++) this.grid[r] = this.emptyLine()
                } else if (mode === 1) {
                    for (let r = 0; r < this.cy; r++) this.grid[r] = this.emptyLine()
                    for (let c = 0; c <= this.cx; c++) this.grid[this.cy][c] = makeCell(' ', { bg: this.curStyle.bg })
                } else if (mode === 2 || mode === 3) {
                    for (let r = 0; r < this.rows; r++) this.grid[r] = this.emptyLine()
                }
                break
            }
            case 'K': {
                const mode = params[0] || 0
                if (mode === 0) {
                    for (let c = this.cx; c < this.cols; c++) this.grid[this.cy][c] = makeCell(' ', { bg: this.curStyle.bg })
                } else if (mode === 1) {
                    for (let c = 0; c <= this.cx; c++) this.grid[this.cy][c] = makeCell(' ', { bg: this.curStyle.bg })
                } else if (mode === 2) {
                    this.grid[this.cy] = this.emptyLine()
                }
                break
            }
            case 'L': {
                const n = Math.min(this.scrollBottom - this.cy + 1, p0())
                for (let i = 0; i < n; i++) {
                    this.grid.splice(this.scrollBottom, 1)
                    this.grid.splice(this.cy, 0, this.emptyLine())
                }
                break
            }
            case 'M': {
                const n = Math.min(this.scrollBottom - this.cy + 1, p0())
                for (let i = 0; i < n; i++) {
                    this.grid.splice(this.cy, 1)
                    this.grid.splice(this.scrollBottom, 0, this.emptyLine())
                }
                break
            }
            case 'P': {
                const n = Math.min(this.cols - this.cx, p0())
                this.grid[this.cy].splice(this.cx, n)
                while (this.grid[this.cy].length < this.cols) {
                    this.grid[this.cy].push(makeCell(' ', { bg: this.curStyle.bg }))
                }
                break
            }
            case '@': {
                const n = Math.min(this.cols - this.cx, p0())
                for (let i = 0; i < n; i++) {
                    this.grid[this.cy].splice(this.cx, 0, makeCell(' ', { bg: this.curStyle.bg }))
                }
                this.grid[this.cy].length = this.cols
                break
            }
            case 'X': {
                const n = Math.min(this.cols - this.cx, p0())
                for (let i = 0; i < n; i++) {
                    this.grid[this.cy][this.cx + i] = makeCell(' ', { bg: this.curStyle.bg })
                }
                break
            }
            case 'S': this.scrollUp(p0()); break
            case 'T': this.scrollDown(p0()); break
            case 'r': {
                const top = Math.max(0, (params[0] || 1) - 1)
                const bot = Math.min(this.rows - 1, (params[1] || this.rows) - 1)
                if (top < bot) {
                    this.scrollTop = top
                    this.scrollBottom = bot
                }
                this.cx = 0
                this.cy = 0
                break
            }
            case 's': this.savedCx = this.cx; this.savedCy = this.cy; break
            case 'u': this.cx = this.savedCx; this.cy = this.savedCy; break
            case 'n': {
                if (params[0] === 6) this.onDataCb?.(`\x1b[${this.cy + 1};${this.cx + 1}R`)
                else if (params[0] === 5) this.onDataCb?.('\x1b[0n')
                break
            }
            case 'c': {
                if (!raw.startsWith('>')) this.onDataCb?.('\x1b[?62;22c')
                break
            }
            case 'm': {
                this.applySgr(params.length === 0 ? [0] : params)
                break
            }
        }
    }

    private applySgr(params: number[]): void {
        for (let i = 0; i < params.length; i++) {
            const p = params[i]
            if (p === 0) {
                this.curStyle = { fg: DEFAULT_FG, bg: DEFAULT_BG, bold: false, dim: false, italic: false, underline: false, inverse: false }
            } else if (p === 1) this.curStyle.bold = true
            else if (p === 2) this.curStyle.dim = true
            else if (p === 3) this.curStyle.italic = true
            else if (p === 4) this.curStyle.underline = true
            else if (p === 7) this.curStyle.inverse = true
            else if (p === 22) { this.curStyle.bold = false; this.curStyle.dim = false }
            else if (p === 23) this.curStyle.italic = false
            else if (p === 24) this.curStyle.underline = false
            else if (p === 27) this.curStyle.inverse = false
            else if (p >= 30 && p <= 37) this.curStyle.fg = ANSI_16[p - 30]
            else if (p === 39) this.curStyle.fg = DEFAULT_FG
            else if (p >= 40 && p <= 47) this.curStyle.bg = ANSI_16[p - 40]
            else if (p === 49) this.curStyle.bg = DEFAULT_BG
            else if (p >= 90 && p <= 97) this.curStyle.fg = ANSI_16[8 + (p - 90)]
            else if (p >= 100 && p <= 107) this.curStyle.bg = ANSI_16[8 + (p - 100)]
            else if (p === 38 || p === 48) {
                const isFg = p === 38
                const mode = params[i + 1]
                if (mode === 5 && i + 2 < params.length) {
                    const col = color256(params[i + 2])
                    if (isFg) this.curStyle.fg = col
                    else this.curStyle.bg = col
                    i += 2
                } else if (mode === 2 && i + 4 < params.length) {
                    const col = `rgb(${params[i + 2]},${params[i + 3]},${params[i + 4]})`
                    if (isFg) this.curStyle.fg = col
                    else this.curStyle.bg = col
                    i += 4
                }
            }
        }
    }

    private getTotalLines(): number {
        return (this.usingAlt ? 0 : this.scrollback.length) + this.rows
    }

    private getGlobalLine(idx: number): Cell[] | undefined {
        if (this.usingAlt) return this.altGrid[idx]
        if (idx < this.scrollback.length) return this.scrollback[idx]
        return this.primaryGrid[idx - this.scrollback.length]
    }

    private getLineText(idx: number): string {
        const line = this.getGlobalLine(idx)
        return line ? line.map(c => c.ch).join('') : ''
    }

    private attachPointerEvents(): void {
        const toCell = (ev: MouseEvent) => {
            const rect = this.canvas.getBoundingClientRect()
            const col = Math.max(0, Math.min(this.cols - 1, Math.floor((ev.clientX - rect.left - 4) / this.charW)))
            const visRow = Math.max(0, Math.min(this.rows - 1, Math.floor((ev.clientY - rect.top - 4) / this.charH)))
            const sbLen = this.usingAlt ? 0 : this.scrollback.length
            const line = Math.max(0, sbLen - this.scrollOffset + visRow)
            return { line, col }
        }

        this.canvas.addEventListener('mousedown', ev => {
            if (ev.button !== 0) return
            this.canvas.focus()
            const pos = toCell(ev)
            this.selStart = pos
            this.selEnd = pos
            this.dragging = true
            this.scheduleRender()
        })

        window.addEventListener('mousemove', ev => {
            if (!this.dragging) return
            this.selEnd = toCell(ev)
            this.scheduleRender()
        })

        window.addEventListener('mouseup', () => {
            this.dragging = false
        })

        this.canvas.addEventListener(
            'wheel',
            ev => {
                if (this.usingAlt) return
                ev.preventDefault()
                const delta = ev.deltaY > 0 ? -3 : 3
                this.scrollOffset = Math.max(0, Math.min(this.scrollback.length, this.scrollOffset + delta))
                this.scheduleRender()
            },
            { passive: false }
        )
    }

    private isSelected(line: number, col: number): boolean {
        if (!this.hasSelection() || !this.selStart || !this.selEnd) return false
        let a = this.selStart
        let b = this.selEnd
        if (a.line > b.line || (a.line === b.line && a.col > b.col)) [a, b] = [b, a]
        if (line < a.line || line > b.line) return false
        if (a.line === b.line) return col >= a.col && col < b.col
        if (line === a.line) return col >= a.col
        if (line === b.line) return col < b.col
        return true
    }

    private scheduleRender(): void {
        if (this.rafPending) return
        this.rafPending = true
        requestAnimationFrame(() => {
            this.rafPending = false
            this.render()
        })
    }

    private render(): void {
        const dpr = window.devicePixelRatio || 1
        const ctx = this.ctx
        ctx.save()
        ctx.scale(dpr, dpr)

        const w = this.canvas.width / dpr
        const h = this.canvas.height / dpr
        ctx.fillStyle = DEFAULT_BG
        ctx.fillRect(0, 0, w, h)

        const padX = 4
        const padY = 4
        const sbLen = this.usingAlt ? 0 : this.scrollback.length
        const startLine = Math.max(0, sbLen - this.scrollOffset)
        const baseFont = `${this.fontSize}px "JetBrains Mono", "Fira Code", "Cascadia Code", Menlo, Monaco, Consolas, monospace`

        ctx.textBaseline = 'top'

        for (let r = 0; r < this.rows; r++) {
            const globalIdx = startLine + r
            const line = this.getGlobalLine(globalIdx)
            if (!line) continue
            const y = padY + r * this.charH

            let matchRanges: [number, number][] = []
            if (this.searchTerm) {
                const rowText = line.map(c => c.ch).join('').toLowerCase()
                let pos = 0
                while ((pos = rowText.indexOf(this.searchTerm, pos)) !== -1) {
                    matchRanges.push([pos, pos + this.searchTerm.length])
                    pos += this.searchTerm.length
                }
            }

            for (let c = 0; c < this.cols; c++) {
                const cell = line[c] || makeCell()
                const x = padX + c * this.charW
                const fg = cell.inverse ? cell.bg : cell.fg
                const bg = cell.inverse ? cell.fg : cell.bg

                if (bg !== DEFAULT_BG) {
                    ctx.fillStyle = bg
                    ctx.fillRect(x, y, Math.ceil(this.charW), this.charH)
                }

                if (matchRanges.some(([s, e]) => c >= s && c < e)) {
                    ctx.fillStyle = 'rgba(250, 204, 21, 0.35)'
                    ctx.fillRect(x, y, Math.ceil(this.charW), this.charH)
                }

                if (this.isSelected(globalIdx, c)) {
                    ctx.fillStyle = SELECTION_BG
                    ctx.fillRect(x, y, Math.ceil(this.charW), this.charH)
                }

                const isLiveCursor =
                    this.scrollOffset === 0 &&
                    this.cursorVisible &&
                    r === this.cy &&
                    c === this.cx

                if (isLiveCursor && (!this.focused || this.blinkOn)) {
                    if (this.focused) {
                        ctx.fillStyle = CURSOR_COLOR
                        ctx.fillRect(x, y, Math.ceil(this.charW), this.charH)
                    } else {
                        ctx.strokeStyle = CURSOR_COLOR
                        ctx.strokeRect(x + 0.5, y + 0.5, Math.ceil(this.charW) - 1, this.charH - 1)
                    }
                }

                if (cell.ch !== ' ') {
                    ctx.font = `${cell.italic ? 'italic ' : ''}${cell.bold ? 'bold ' : ''}${baseFont}`
                    ctx.fillStyle =
                        isLiveCursor && this.focused && this.blinkOn
                            ? '#090d16'
                            : fg
                    ctx.fillText(cell.ch, x, y + 2)
                }

                if (cell.underline) {
                    ctx.fillStyle = fg
                    ctx.fillRect(x, y + this.charH - 2, Math.ceil(this.charW), 1)
                }
            }
        }

        ctx.restore()
    }
}
