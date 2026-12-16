/** Keep app deep links usable while rejecting executable and local-file URLs. */
export function isSafeNavigationUrl(value: string): boolean {
    if (!value.trim()) return false
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i)
        if (code < 32 || code === 127) return false
    }
    try {
        const url = new URL(value, 'https://subscription.invalid/')
        return !['javascript:', 'data:', 'vbscript:', 'file:', 'blob:', 'about:'].includes(url.protocol)
    } catch {
        return false
    }
}
