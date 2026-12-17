type LocalSocksInbound = {
    tag: string
    endpoint: string
    protocol: 'socks' | 'mixed'
    auth: 'noauth' | 'password' | null
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

export function localSocksInbounds(config: unknown): LocalSocksInbound[] {
    if (!isObject(config) || !Array.isArray(config.inbounds)) return []
    return config.inbounds.flatMap((inbound: unknown) => {
        if (!isObject(inbound)) return []
        const { tag, protocol, listen, port, settings } = inbound
        if (
            typeof tag !== 'string' ||
            !tag ||
            (protocol !== 'socks' && protocol !== 'mixed') ||
            (listen !== '127.0.0.1' && listen !== '::1')
        )
            return []
        const address = listen === '::1' ? '[::1]' : listen
        const endpoint =
            typeof port === 'number' || typeof port === 'string' ? address + ':' + port : address
        const auth = isObject(settings) ? settings.auth : undefined
        return [
            {
                tag,
                endpoint,
                protocol,
                auth:
                    auth === 'password'
                        ? auth
                        : auth === 'noauth' || auth === undefined
                          ? 'noauth'
                          : null
            }
        ]
    })
}
