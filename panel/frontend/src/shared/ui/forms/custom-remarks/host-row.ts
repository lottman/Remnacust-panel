export function readHostRow(value: string): { text: string; hostUuid: string | null } {
    if (value.trimStart().startsWith('{')) {
        try {
            const row = JSON.parse(value)
            if (
                row?.type === 'host' &&
                typeof row.hostUuid === 'string' &&
                typeof row.text === 'string'
            )
                return { text: row.text, hostUuid: row.hostUuid }
        } catch {
            return { text: value, hostUuid: null }
        }
    }
    return { text: value, hostUuid: null }
}

export function writeHostRow(text: string, hostUuid: string | null): string {
    return hostUuid ? JSON.stringify({ type: 'host', hostUuid, text }) : text
}
