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
            typeof listen !== 'string'
        )
            return []
        const auth = isObject(settings) ? settings.auth : undefined
        if (
            listen !== '127.0.0.1' &&
            listen !== '::1' &&
            (auth !== 'password' ||
                !/^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(listen) ||
                !/^\d+\.\d+\.\d+\.\d+$/.test(listen) ||
                listen
                    .split('.')
                    .some((part) => String(Number(part)) !== part || Number(part) > 255))
        )
            return []
        const address = listen === '::1' ? '[::1]' : listen
        const endpoint =
            typeof port === 'number' || typeof port === 'string' ? address + ':' + port : address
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

export function isStandaloneLocalProxyConfig(config: unknown): boolean {
    return (
        isObject(config) &&
        Array.isArray(config.inbounds) &&
        config.inbounds.length > 0 &&
        localSocksInbounds(config).length === config.inbounds.length
    )
}
