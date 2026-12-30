import { MAX_SUBSCRIPTION_HEADER_BYTES, serializedHeaderBytes } from './active-expiry-remarks';

export function applyGeofileNotice(
    headers: Record<string, string | undefined>,
    extra: Record<string, string> | undefined,
    message?: string,
): void {
    if (
        typeof message !== 'string' ||
        !message.trim() ||
        message.length > 120 ||
        /\p{Cc}/u.test(message)
    )
        return;
    const combined = { ...headers, ...extra };
    if (Object.keys(combined).some((key) => key.toLowerCase() === 'announce')) return;
    const announce = 'base64:' + Buffer.from(message.trim()).toString('base64');
    if (serializedHeaderBytes({ ...combined, announce }) <= MAX_SUBSCRIPTION_HEADER_BYTES)
        headers.announce = announce;
}
