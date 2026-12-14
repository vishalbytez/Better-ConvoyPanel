const KEY_MAP: Record<string, number> = {
    Backspace: 0xff08,
    Tab: 0xff09,
    Enter: 0xff0d,
    Pause: 0xff13,
    ScrollLock: 0xff14,
    Escape: 0xff1b,
    Delete: 0xffff,
    Home: 0xff50,
    ArrowLeft: 0xff51,
    ArrowUp: 0xff52,
    ArrowRight: 0xff53,
    ArrowDown: 0xff54,
    PageUp: 0xff55,
    PageDown: 0xff56,
    End: 0xff57,
    PrintScreen: 0xff61,
    Insert: 0xff63,
    ContextMenu: 0xff67,
    NumLock: 0xff7f,
    F1: 0xffbe,
    F2: 0xffbf,
    F3: 0xffc0,
    F4: 0xffc1,
    F5: 0xffc2,
    F6: 0xffc3,
    F7: 0xffc4,
    F8: 0xffc5,
    F9: 0xffc6,
    F10: 0xffc7,
    F11: 0xffc8,
    F12: 0xffc9,
    ShiftLeft: 0xffe1,
    ShiftRight: 0xffe2,
    ControlLeft: 0xffe3,
    ControlRight: 0xffe4,
    CapsLock: 0xffe5,
    AltLeft: 0xffe9,
    AltRight: 0xffea,
    MetaLeft: 0xffeb,
    MetaRight: 0xffec,
    OSLeft: 0xffeb,
    OSRight: 0xffec,
}

export const XK_Control_L = 0xffe3
export const XK_Alt_L = 0xffe9
export const XK_Delete = 0xffff
export const XK_Super_L = 0xffeb
export const XK_Tab = 0xff09
export const XK_Return = 0xff0d

export function eventToKeySym(e: KeyboardEvent): number | null {
    if (KEY_MAP[e.code]) return KEY_MAP[e.code]
    if (KEY_MAP[e.key]) return KEY_MAP[e.key]

    if (e.key === 'Shift') return 0xffe1
    if (e.key === 'Control') return 0xffe3
    if (e.key === 'Alt') return 0xffe9
    if (e.key === 'Meta') return 0xffeb

    if (e.key && e.key.length === 1) {
        const cp = e.key.codePointAt(0)!
        if (cp >= 0x20 && cp <= 0xff) return cp
        return 0x01000000 + cp
    }

    return null
}
