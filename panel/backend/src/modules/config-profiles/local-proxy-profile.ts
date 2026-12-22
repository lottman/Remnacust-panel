export function isStandaloneLocalProxyProfile(profile: {
    config: unknown;
    inbounds: readonly unknown[];
}): boolean {
    const inbounds = (profile.config as { inbounds?: unknown } | null)?.inbounds;
    return (
        profile.inbounds.length === 0 &&
        Array.isArray(inbounds) &&
        inbounds.length > 0 &&
        inbounds.every((inbound) => ['socks', 'mixed'].includes(inbound?.protocol))
    );
}
