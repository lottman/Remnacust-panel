export function isStandaloneLocalProxyProfile(profile: {
    config: unknown;
    inbounds: readonly unknown[];
}): boolean {
    const inbounds = (profile.config as { inbounds?: unknown } | null)?.inbounds;
    return (
        Array.isArray(inbounds) &&
        inbounds.some((inbound) => ['socks', 'mixed'].includes(inbound?.protocol))
    );
}
