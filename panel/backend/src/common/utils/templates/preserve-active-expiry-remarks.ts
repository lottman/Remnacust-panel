import type { TCustomRemarks } from '@libs/contracts/models/subscription-settings/custom-remarks.schema';

export function preserveActiveExpiryRemarks<T extends TCustomRemarks | null | undefined>(
    incoming: T,
    previous: unknown,
): T {
    if (!incoming || !previous || typeof previous !== 'object') return incoming;
    const result = { ...incoming };
    for (const key of ['activeExpiry', 'geofilesInstalling'] as const) {
        if (!Object.hasOwn(incoming, key) && Object.hasOwn(previous, key))
            Object.assign(result, { [key]: (previous as TCustomRemarks)[key] });
    }
    return result;
}
