export class IncompleteDataError extends Error {
    constructor() {
        super('Incomplete RFB frame')
    }
}

export class BinaryReader {
    private buf = new Uint8Array(65536)
    private head = 0
    private tail = 0
    private savedHead = 0

    get length(): number {
        return this.tail - this.head
    }

    append(chunk: Uint8Array): void {
        const len = chunk.length
        if (len === 0) return

        // Compact if needed
        if (this.head > 0 && this.tail + len > this.buf.length) {
            const avail = this.tail - this.head
            this.buf.copyWithin(0, this.head, this.tail)
            this.head = 0
            this.tail = avail
            this.savedHead = 0
        }

        // Grow capacity if still too small
        if (this.tail + len > this.buf.length) {
            let nextCap = this.buf.length * 2
            while (nextCap < this.tail + len) nextCap *= 2
            const next = new Uint8Array(nextCap)
            next.set(this.buf.subarray(this.head, this.tail), 0)
            this.tail = this.tail - this.head
            this.head = 0
            this.savedHead = 0
            this.buf = next
        }

        this.buf.set(chunk, this.tail)
        this.tail += len
    }

    mark(): void {
        this.savedHead = this.head
    }

    rollback(): void {
        this.head = this.savedHead
    }

    clear(): void {
        this.head = 0
        this.tail = 0
        this.savedHead = 0
    }

    ensure(n: number): void {
        if (this.tail - this.head < n) {
            throw new IncompleteDataError()
        }
    }

    readU8(): number {
        this.ensure(1)
        return this.buf[this.head++]
    }

    readU16(): number {
        this.ensure(2)
        const v = (this.buf[this.head] << 8) | this.buf[this.head + 1]
        this.head += 2
        return v
    }

    readS16(): number {
        const u = this.readU16()
        return u >= 0x8000 ? u - 0x10000 : u
    }

    readU32(): number {
        this.ensure(4)
        const v =
            ((this.buf[this.head] << 24) |
                (this.buf[this.head + 1] << 16) |
                (this.buf[this.head + 2] << 8) |
                this.buf[this.head + 3]) >>>
            0
        this.head += 4
        return v
    }

    readS32(): number {
        const u = this.readU32()
        return u >= 0x80000000 ? u - 0x100000000 : u
    }

    readBytes(n: number): Uint8Array {
        this.ensure(n)
        const slice = this.buf.slice(this.head, this.head + n)
        this.head += n
        return slice
    }

    skip(n: number): void {
        this.ensure(n)
        this.head += n
    }

    readAscii(n: number): string {
        const bytes = this.readBytes(n)
        return new TextDecoder('utf-8').decode(bytes)
    }
}
