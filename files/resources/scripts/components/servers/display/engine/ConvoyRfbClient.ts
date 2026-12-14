import { Unzlib } from 'fflate'
import { BinaryReader, IncompleteDataError } from './BinaryReader'
import { encryptVncChallenge } from './des'
import { XK_Alt_L, XK_Control_L, XK_Delete, XK_Return, XK_Super_L, XK_Tab } from './keySyms'

export type QualityPreset = 'ultra' | 'balanced' | 'low'

export interface DisplayStats {
    width: number
    height: number
    fps: number
    kbps: number
}

interface Callbacks {
    onConnect?: () => void
    onFirstFrame?: () => void
    onDisconnect?: (reason?: string) => void
    onResize?: (width: number, height: number) => void
    onCursor?: (dataUrl: string, hotX: number, hotY: number) => void
    onClipboard?: (text: string) => void
    onStats?: (stats: DisplayStats) => void
}

const enum State {
    ProtocolVersion,
    SecurityTypes,
    VncAuthChallenge,
    SecurityResult,
    ServerInit,
    Normal,
}

export class ConvoyRfbClient {
    private ws: WebSocket
    private canvas: HTMLCanvasElement
    private ctx: CanvasRenderingContext2D
    private reader = new BinaryReader()
    private state = State.ProtocolVersion
    private password?: string
    private cb: Callbacks
    private preset: QualityPreset

    private fbWidth = 0
    private fbHeight = 0
    private extDesktopSupported = false
    private continuousUpdatesSupported = false
    private gotPixelRect = false
    private pendingRects = 0
    private frameImageData: ImageData | null = null

    // Persistent continuous zlib decompressors (RFB Zlib & ZRLE maintain single z_stream per session)
    private zlibDecoder: Unzlib
    private zlibChunks: Uint8Array[] = []
    private zrleDecoder: Unzlib
    private zrleChunks: Uint8Array[] = []

    // Hextile per-rect running colors
    private hexBg = [0, 0, 0]
    private hexFg = [255, 255, 255]

    // Stats tracking
    private frameCount = 0
    private byteCount = 0
    private statsTimer: number | undefined
    private disposed = false

    constructor(
        wsUrl: string,
        canvas: HTMLCanvasElement,
        opts: { password?: string; preset?: QualityPreset; callbacks?: Callbacks } = {}
    ) {
        this.canvas = canvas
        const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true })
        if (!ctx) throw new Error('2D canvas unavailable')
        this.ctx = ctx
        this.password = opts.password
        this.preset = opts.preset ?? 'ultra'
        this.cb = opts.callbacks ?? {}

        this.zlibDecoder = new Unzlib(chunk => {
            this.zlibChunks.push(chunk)
        })
        this.zrleDecoder = new Unzlib(chunk => {
            this.zrleChunks.push(chunk)
        })

        this.ws = new WebSocket(wsUrl)
        this.ws.binaryType = 'arraybuffer'

        this.ws.addEventListener('message', ev => {
            if (this.disposed) return
            const bytes =
                ev.data instanceof ArrayBuffer
                    ? new Uint8Array(ev.data)
                    : new TextEncoder().encode(String(ev.data))
            this.byteCount += bytes.length
            this.reader.append(bytes)
            this.processBuffer()
        })

        this.ws.addEventListener('close', () => {
            if (this.disposed) return
            this.cleanupStats()
            this.cb.onDisconnect?.()
        })

        this.ws.addEventListener('error', () => {
            if (this.disposed) return
            this.cleanupStats()
            this.cb.onDisconnect?.('Connection error')
        })

        this.statsTimer = window.setInterval(() => {
            this.cb.onStats?.({
                width: this.fbWidth,
                height: this.fbHeight,
                fps: this.frameCount,
                kbps: Math.round((this.byteCount * 8) / 1024),
            })
            this.frameCount = 0
            this.byteCount = 0
        }, 1000)
    }

    setQualityPreset(preset: QualityPreset): void {
        this.preset = preset
        if (this.state === State.Normal) {
            this.sendEncodings()
        }
    }

    requestGuestResolution(width: number, height: number): void {
        if (
            this.state !== State.Normal ||
            !this.extDesktopSupported ||
            width < 320 ||
            height < 240
        ) {
            return
        }
        const buf = new Uint8Array(24)
        const dv = new DataView(buf.buffer)
        buf[0] = 251 // SetDesktopSize
        dv.setUint16(2, Math.min(3840, Math.round(width)), false)
        dv.setUint16(4, Math.min(2160, Math.round(height)), false)
        buf[6] = 1 // number-of-screens
        dv.setUint32(8, 1, false)
        dv.setUint16(12, 0, false)
        dv.setUint16(14, 0, false)
        dv.setUint16(16, Math.min(3840, Math.round(width)), false)
        dv.setUint16(18, Math.min(2160, Math.round(height)), false)
        dv.setUint32(20, 0, false)
        this.send(buf)
    }

    sendPointer(x: number, y: number, buttonMask: number): void {
        if (this.state !== State.Normal) return
        const cx = Math.max(0, Math.min(this.fbWidth - 1, Math.round(x)))
        const cy = Math.max(0, Math.min(this.fbHeight - 1, Math.round(y)))
        const buf = new Uint8Array(6)
        const dv = new DataView(buf.buffer)
        buf[0] = 5
        buf[1] = buttonMask & 0xff
        dv.setUint16(2, cx, false)
        dv.setUint16(4, cy, false)
        this.send(buf)
    }

    sendKey(keysym: number, down: boolean): void {
        if (this.state !== State.Normal) return
        const buf = new Uint8Array(8)
        const dv = new DataView(buf.buffer)
        buf[0] = 4
        buf[1] = down ? 1 : 0
        dv.setUint32(4, keysym >>> 0, false)
        this.send(buf)
    }

    tapKey(keysym: number): void {
        this.sendKey(keysym, true)
        this.sendKey(keysym, false)
    }

    sendCtrlAltDel(): void {
        this.sendKey(XK_Control_L, true)
        this.sendKey(XK_Alt_L, true)
        this.sendKey(XK_Delete, true)
        this.sendKey(XK_Delete, false)
        this.sendKey(XK_Alt_L, false)
        this.sendKey(XK_Control_L, false)
    }

    sendWinKey(): void {
        this.tapKey(XK_Super_L)
    }

    sendAltTab(): void {
        this.sendKey(XK_Alt_L, true)
        this.tapKey(XK_Tab)
        this.sendKey(XK_Alt_L, false)
    }

    releaseModifiers(): void {
        if (this.state !== State.Normal) return
        for (const ks of [0xffe1, 0xffe2, 0xffe3, 0xffe4, 0xffe9, 0xffea, 0xffeb, 0xffec]) {
            this.sendKey(ks, false)
        }
    }

    sendCutText(text: string): void {
        if (this.state !== State.Normal || !text) return
        const latin1 = new Uint8Array(text.length)
        for (let i = 0; i < text.length; i++) {
            latin1[i] = text.charCodeAt(i) & 0xff
        }
        const cut = new Uint8Array(8 + latin1.length)
        const dv = new DataView(cut.buffer)
        cut[0] = 6
        dv.setUint32(4, latin1.length, false)
        cut.set(latin1, 8)
        this.send(cut)
    }

    sendClipboardText(text: string): void {
        if (this.state !== State.Normal || !text) return
        this.releaseModifiers()
        this.sendCutText(text)
        for (const ch of text) {
            if (ch === '\n') {
                this.tapKey(XK_Return)
            } else if (ch === '\r') {
                continue
            } else if (ch === '\t') {
                this.tapKey(XK_Tab)
            } else {
                const cp = ch.codePointAt(0)!
                if (cp >= 0x20 && cp <= 0x7e) {
                    this.tapKey(cp)
                }
            }
        }
    }

    disconnect(): void {
        this.disposed = true
        this.cleanupStats()
        if (this.ws.readyState <= WebSocket.OPEN) {
            this.ws.close()
        }
        this.reader.clear()
    }

    private cleanupStats(): void {
        if (this.statsTimer) {
            clearInterval(this.statsTimer)
            this.statsTimer = undefined
        }
    }

    private send(data: Uint8Array): void {
        if (this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(data)
        }
    }

    private processBuffer(): void {
        while (this.reader.length > 0 && !this.disposed) {
            this.reader.mark()
            try {
                switch (this.state) {
                    case State.ProtocolVersion: {
                        this.reader.readAscii(12)
                        this.send(new TextEncoder().encode('RFB 003.008\n'))
                        this.state = State.SecurityTypes
                        break
                    }
                    case State.SecurityTypes: {
                        const count = this.reader.readU8()
                        if (count === 0) {
                            const len = this.reader.readU32()
                            const err = this.reader.readAscii(len)
                            this.disconnect()
                            this.cb.onDisconnect?.(err)
                            return
                        }
                        const types = this.reader.readBytes(count)
                        if (types.includes(1)) {
                            this.send(new Uint8Array([1]))
                            this.state = State.SecurityResult
                        } else if (types.includes(2)) {
                            this.send(new Uint8Array([2]))
                            this.state = State.VncAuthChallenge
                        } else {
                            this.disconnect()
                            this.cb.onDisconnect?.('Unsupported auth')
                            return
                        }
                        break
                    }
                    case State.VncAuthChallenge: {
                        const challenge = this.reader.readBytes(16)
                        const resp = encryptVncChallenge(
                            challenge,
                            this.password || ''
                        )
                        this.send(resp)
                        this.state = State.SecurityResult
                        break
                    }
                    case State.SecurityResult: {
                        const result = this.reader.readU32()
                        if (result !== 0) {
                            const len = this.reader.length >= 4 ? this.reader.readU32() : 0
                            const msg = len > 0 ? this.reader.readAscii(len) : 'Auth failed'
                            this.disconnect()
                            this.cb.onDisconnect?.(msg)
                            return
                        }
                        this.send(new Uint8Array([1])) // ClientInit shared=1
                        this.state = State.ServerInit
                        break
                    }
                    case State.ServerInit: {
                        const w = this.reader.readU16()
                        const h = this.reader.readU16()
                        this.reader.skip(16) // ignore initial pixel format, we set RGBA 32bpp next
                        const nameLen = this.reader.readU32()
                        this.reader.skip(nameLen)

                        this.resizeCanvas(w, h)
                        this.sendSetPixelFormat()
                        this.sendEncodings()
                        this.state = State.Normal
                        this.cb.onConnect?.()
                        this.requestFramebufferUpdate(false)
                        break
                    }
                    case State.Normal: {
                        this.handleServerMessage()
                        break
                    }
                }
            } catch (err) {
                if (err instanceof IncompleteDataError) {
                    this.reader.rollback()
                    return
                }
                console.error('ConvoyRFB error:', err)
                this.disconnect()
                this.cb.onDisconnect?.('Protocol error')
                return
            }
        }
    }

    private resizeCanvas(w: number, h: number): void {
        if (w <= 0 || h <= 0) return
        if (this.fbWidth === w && this.fbHeight === h) return
        this.fbWidth = w
        this.fbHeight = h
        this.canvas.width = w
        this.canvas.height = h
        this.frameImageData = this.ctx.createImageData(w, h)
        this.cb.onResize?.(w, h)
    }

    private sendSetPixelFormat(): void {
        // 32bpp RGBA little-endian directly matching Canvas ImageData
        const buf = new Uint8Array(20)
        const dv = new DataView(buf.buffer)
        buf[0] = 0
        buf[4] = 32 // bits-per-pixel
        buf[5] = 24 // depth
        buf[6] = 0 // big-endian = 0
        buf[7] = 1 // true-colour = 1
        dv.setUint16(8, 255, false)
        dv.setUint16(10, 255, false)
        dv.setUint16(12, 255, false)
        buf[14] = 0 // red-shift
        buf[15] = 8 // green-shift
        buf[16] = 16 // blue-shift
        this.send(buf)
    }

    private sendEncodings(): void {
        let encs: number[]
        if (this.preset === 'ultra') {
            // ZRLE + CopyRect + Zlib + Hextile + Raw: 3x smaller first frame & fast incremental updates
            encs = [16, 1, 6, 5, 0, -223, -308, -239, -313, -224]
        } else if (this.preset === 'balanced') {
            encs = [16, 1, 5, 6, 0, -223, -308, -239, -313, -224]
        } else {
            encs = [16, 6, 1, 5, 0, -223, -308, -239, -313, -224]
        }
        const buf = new Uint8Array(4 + encs.length * 4)
        const dv = new DataView(buf.buffer)
        buf[0] = 2
        dv.setUint16(2, encs.length, false)
        encs.forEach((enc, i) => dv.setInt32(4 + i * 4, enc, false))
        this.send(buf)
    }

    private requestFramebufferUpdate(incremental: boolean): void {
        if (this.fbWidth === 0 || this.fbHeight === 0) return
        const buf = new Uint8Array(10)
        const dv = new DataView(buf.buffer)
        buf[0] = 3
        buf[1] = incremental ? 1 : 0
        dv.setUint16(2, 0, false)
        dv.setUint16(4, 0, false)
        dv.setUint16(6, this.fbWidth, false)
        dv.setUint16(8, this.fbHeight, false)
        this.send(buf)
    }

    private handleServerMessage(): void {
        if (this.pendingRects > 0) {
            this.drainPendingRects()
            return
        }
        const msgType = this.reader.readU8()
        switch (msgType) {
            case 0: {
                // FramebufferUpdate
                this.reader.skip(1)
                this.pendingRects = this.reader.readU16()
                this.reader.mark()
                this.drainPendingRects()
                break
            }
            case 1: {
                // SetColourMapEntries (unused in 32bpp truecolor)
                this.reader.skip(1)
                this.reader.skip(2)
                const count = this.reader.readU16()
                this.reader.skip(count * 6)
                break
            }
            case 2: {
                // Bell
                break
            }
            case 3: {
                // ServerCutText
                this.reader.skip(3)
                const len = this.reader.readU32()
                const txt = this.reader.readAscii(len)
                this.cb.onClipboard?.(txt)
                break
            }
            case 150: {
                // EndOfContinuousUpdates
                break
            }
            default:
                throw new Error(`Unknown RFB message ${msgType}`)
        }
    }

    private drainPendingRects(): void {
        while (this.pendingRects > 0) {
            this.reader.mark()
            const savedBg = [...this.hexBg]
            const savedFg = [...this.hexFg]
            try {
                const x = this.reader.readU16()
                const y = this.reader.readU16()
                const w = this.reader.readU16()
                const h = this.reader.readU16()
                const enc = this.reader.readS32()

                if (enc === -224) {
                    this.pendingRects = 0
                    break
                }
                this.decodeRect(x, y, w, h, enc)
                this.pendingRects--
            } catch (err) {
                this.hexBg = savedBg
                this.hexFg = savedFg
                throw err
            }
        }
        if (this.frameCount === 0 && this.gotPixelRect) {
            this.cb.onFirstFrame?.()
        }
        if (this.gotPixelRect) this.frameCount++
        if (!this.continuousUpdatesSupported && this.gotPixelRect) {
            this.requestFramebufferUpdate(true)
        }
    }

    private decodeRect(
        x: number,
        y: number,
        w: number,
        h: number,
        enc: number
    ): void {
        switch (enc) {
            case 0: {
                // Raw
                this.gotPixelRect = true
                const raw = this.reader.readBytes(w * h * 4)
                this.blitRgba(x, y, w, h, raw)
                break
            }
            case 1: {
                // CopyRect
                this.gotPixelRect = true
                const sx = this.reader.readU16()
                const sy = this.reader.readU16()
                if (w > 0 && h > 0) {
                    this.ctx.drawImage(this.canvas, sx, sy, w, h, x, y, w, h)
                }
                break
            }
            case 5: {
                // Hextile
                this.gotPixelRect = true
                this.decodeHextile(x, y, w, h)
                break
            }
            case 6: {
                // Zlib
                this.gotPixelRect = true
                const len = this.reader.readU32()
                const compressed = this.reader.readBytes(len)
                const inflated = this.inflateZlibChunk(compressed)
                this.blitRgba(x, y, w, h, inflated)
                break
            }
            case 16: {
                // ZRLE
                this.gotPixelRect = true
                const len = this.reader.readU32()
                const compressed = this.reader.readBytes(len)
                const inflated = this.inflateZrleChunk(compressed)
                this.decodeZrleTiles(x, y, w, h, inflated)
                break
            }
            case -223: {
                // DesktopSize
                this.resizeCanvas(w, h)
                break
            }
            case -308: {
                // ExtendedDesktopSize
                const numScreens = this.reader.readU8()
                this.reader.skip(3)
                this.reader.skip(numScreens * 16)
                this.extDesktopSupported = true
                this.resizeCanvas(w, h)
                break
            }
            case -239: {
                // Rich Cursor
                this.decodeCursor(x, y, w, h)
                break
            }
            case -313: {
                // ContinuousUpdates pseudo-encoding support
                if (!this.continuousUpdatesSupported) {
                    this.continuousUpdatesSupported = true
                    const buf = new Uint8Array(10)
                    const dv = new DataView(buf.buffer)
                    buf[0] = 150
                    buf[1] = 1
                    dv.setUint16(6, this.fbWidth, false)
                    dv.setUint16(8, this.fbHeight, false)
                    this.send(buf)
                }
                break
            }
            default:
                throw new Error(`Unsupported encoding ${enc}`)
        }
    }

    private blitRgba(
        x: number,
        y: number,
        w: number,
        h: number,
        rgba: Uint8Array
    ): void {
        if (w <= 0 || h <= 0 || rgba.length < w * h * 4) return
        const img = this.ctx.createImageData(w, h)
        const dst = img.data
        dst.set(rgba.subarray(0, w * h * 4))
        for (let i = 3; i < dst.length; i += 4) {
            dst[i] = 255
        }
        this.ctx.putImageData(img, x, y)
    }

    private inflateZlibChunk(compressed: Uint8Array): Uint8Array {
        this.zlibChunks = []
        this.zlibDecoder.push(compressed, false)
        return this.concatChunks(this.zlibChunks)
    }

    private inflateZrleChunk(compressed: Uint8Array): Uint8Array {
        this.zrleChunks = []
        this.zrleDecoder.push(compressed, false)
        return this.concatChunks(this.zrleChunks)
    }

    private concatChunks(chunks: Uint8Array[]): Uint8Array {
        if (chunks.length === 1) return chunks[0]
        let total = 0
        for (const c of chunks) total += c.length
        const out = new Uint8Array(total)
        let off = 0
        for (const c of chunks) {
            out.set(c, off)
            off += c.length
        }
        return out
    }

    private decodeHextile(x: number, y: number, w: number, h: number): void {
        for (let ty = y; ty < y + h; ty += 16) {
            const th = Math.min(16, y + h - ty)
            for (let tx = x; tx < x + w; tx += 16) {
                const tw = Math.min(16, x + w - tx)
                const subenc = this.reader.readU8()

                if (subenc & 1) {
                    const raw = this.reader.readBytes(tw * th * 4)
                    this.blitRgba(tx, ty, tw, th, raw)
                    continue
                }

                if (subenc & 2) {
                    const p = this.reader.readBytes(4)
                    this.hexBg = [p[0], p[1], p[2]]
                }
                this.ctx.fillStyle = `rgb(${this.hexBg[0]},${this.hexBg[1]},${this.hexBg[2]})`
                this.ctx.fillRect(tx, ty, tw, th)

                if (subenc & 4) {
                    const p = this.reader.readBytes(4)
                    this.hexFg = [p[0], p[1], p[2]]
                }

                if (subenc & 8) {
                    const count = this.reader.readU8()
                    const colored = Boolean(subenc & 16)
                    for (let i = 0; i < count; i++) {
                        let color = this.hexFg
                        if (colored) {
                            const p = this.reader.readBytes(4)
                            color = [p[0], p[1], p[2]]
                        }
                        const xy = this.reader.readU8()
                        const wh = this.reader.readU8()
                        const sx = xy >> 4
                        const sy = xy & 0xf
                        const sw = (wh >> 4) + 1
                        const sh = (wh & 0xf) + 1
                        this.ctx.fillStyle = `rgb(${color[0]},${color[1]},${color[2]})`
                        this.ctx.fillRect(tx + sx, ty + sy, sw, sh)
                    }
                }
            }
        }
    }

    private decodeZrleTiles(
        x: number,
        y: number,
        w: number,
        h: number,
        data: Uint8Array
    ): void {
        let off = 0
        const readCpixel = (): [number, number, number] => {
            const r = data[off++]
            const g = data[off++]
            const b = data[off++]
            return [r, g, b]
        }

        for (let ty = y; ty < y + h; ty += 64) {
            const th = Math.min(64, y + h - ty)
            for (let tx = x; tx < x + w; tx += 64) {
                const tw = Math.min(64, x + w - tx)
                const subenc = data[off++]
                const rle = (subenc & 128) !== 0
                const palSize = subenc & 127

                if (!rle && palSize === 0) {
                    const img = this.ctx.createImageData(tw, th)
                    const dst = img.data
                    for (let i = 0; i < tw * th; i++) {
                        dst[i * 4] = data[off++]
                        dst[i * 4 + 1] = data[off++]
                        dst[i * 4 + 2] = data[off++]
                        dst[i * 4 + 3] = 255
                    }
                    this.ctx.putImageData(img, tx, ty)
                } else if (!rle && palSize === 1) {
                    const [r, g, b] = readCpixel()
                    this.ctx.fillStyle = `rgb(${r},${g},${b})`
                    this.ctx.fillRect(tx, ty, tw, th)
                } else if (!rle && palSize >= 2 && palSize <= 16) {
                    const pal: [number, number, number][] = []
                    for (let i = 0; i < palSize; i++) pal.push(readCpixel())
                    const bits = palSize === 2 ? 1 : palSize <= 4 ? 2 : 4
                    const mask = (1 << bits) - 1
                    const img = this.ctx.createImageData(tw, th)
                    const dst = img.data
                    for (let row = 0; row < th; row++) {
                        let byteVal = 0
                        let remBits = 0
                        for (let col = 0; col < tw; col++) {
                            if (remBits === 0) {
                                byteVal = data[off++]
                                remBits = 8
                            }
                            remBits -= bits
                            const idx = (byteVal >> remBits) & mask
                            const [r, g, b] = pal[idx] || [0, 0, 0]
                            const p = (row * tw + col) * 4
                            dst[p] = r
                            dst[p + 1] = g
                            dst[p + 2] = b
                            dst[p + 3] = 255
                        }
                    }
                    this.ctx.putImageData(img, tx, ty)
                } else if (rle && palSize === 0) {
                    const img = this.ctx.createImageData(tw, th)
                    const dst = img.data
                    let p = 0
                    const total = tw * th
                    while (p < total) {
                        const [r, g, b] = readCpixel()
                        let run = 1
                        while (true) {
                            const bLen = data[off++]
                            run += bLen
                            if (bLen !== 255) break
                        }
                        for (let k = 0; k < run && p < total; k++, p++) {
                            dst[p * 4] = r
                            dst[p * 4 + 1] = g
                            dst[p * 4 + 2] = b
                            dst[p * 4 + 3] = 255
                        }
                    }
                    this.ctx.putImageData(img, tx, ty)
                } else if (rle && palSize >= 128 - 128) {
                    const pal: [number, number, number][] = []
                    for (let i = 0; i < palSize; i++) pal.push(readCpixel())
                    const img = this.ctx.createImageData(tw, th)
                    const dst = img.data
                    let p = 0
                    const total = tw * th
                    while (p < total) {
                        const idxByte = data[off++]
                        const isRun = (idxByte & 128) !== 0
                        const idx = idxByte & 127
                        const [r, g, b] = pal[idx] || [0, 0, 0]
                        let run = 1
                        if (isRun) {
                            while (true) {
                                const bLen = data[off++]
                                run += bLen
                                if (bLen !== 255) break
                            }
                        }
                        for (let k = 0; k < run && p < total; k++, p++) {
                            dst[p * 4] = r
                            dst[p * 4 + 1] = g
                            dst[p * 4 + 2] = b
                            dst[p * 4 + 3] = 255
                        }
                    }
                    this.ctx.putImageData(img, tx, ty)
                }
            }
        }
    }

    private decodeCursor(hotX: number, hotY: number, w: number, h: number): void {
        const pixLen = w * h * 4
        const maskRow = Math.floor((w + 7) / 8)
        const maskLen = maskRow * h
        const pixels = this.reader.readBytes(pixLen)
        const mask = this.reader.readBytes(maskLen)
        if (w <= 0 || h <= 0) return

        const offCanvas = document.createElement('canvas')
        offCanvas.width = w
        offCanvas.height = h
        const octx = offCanvas.getContext('2d')
        if (!octx) return
        const img = octx.createImageData(w, h)
        for (let row = 0; row < h; row++) {
            for (let col = 0; col < w; col++) {
                const idx = (row * w + col) * 4
                const bit =
                    (mask[row * maskRow + (col >> 3)] >> (7 - (col & 7))) & 1
                img.data[idx] = pixels[idx]
                img.data[idx + 1] = pixels[idx + 1]
                img.data[idx + 2] = pixels[idx + 2]
                img.data[idx + 3] = bit ? 255 : 0
            }
        }
        octx.putImageData(img, 0, 0)
        this.cb.onCursor?.(offCanvas.toDataURL(), hotX, hotY)
    }
}
