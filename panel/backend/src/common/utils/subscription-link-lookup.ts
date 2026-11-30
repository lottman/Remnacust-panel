import { REQUEST_TEMPLATE_TYPE_VALUES } from '@libs/contracts/constants';

type LookupDomain = { domain: string; path: string; uuid?: string; kind?: string };

const subscriptionKey = /^[A-Za-z0-9_-]{1,64}$/;
const deviceToken = /^[A-Za-z0-9_-]{14,86}\.[A-Za-z0-9_-]{43}$/;
const formats: ReadonlySet<string> = new Set(REQUEST_TEMPLATE_TYPE_VALUES);

export function subscriptionKeyFromLink(input: string, domains: readonly LookupDomain[]) {
    const value = input.trim();
    const rawPath = /^https:\/\/[a-z0-9.-]+(?::443)?(\/[^?#]*)?(?:[?#]|$)/i.exec(value)?.[1];
    if (
        !rawPath ||
        /[%\\\s]/.test(rawPath) ||
        rawPath.includes('//') ||
        rawPath.split('/').some((part) => part === '.' || part === '..')
    )
        return;
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return;
    }
    if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.port ||
        url.pathname !== rawPath
    )
        return;
    const path = rawPath.replace(/\/$/, '');
    for (const domain of domains) {
        if (domain.domain !== url.hostname) continue;
        const bases = [domain.path];
        if (domain.kind === 'CDN' && domain.uuid) bases.push(`${domain.path}/cdn/${domain.uuid}`);
        for (const base of bases) {
            if (!path.startsWith(base + '/')) continue;
            const [key, ...suffix] = path.slice(base.length + 1).split('/');
            if (!subscriptionKey.test(key)) continue;
            if (
                suffix.length === 0 ||
                (suffix.length === 1 && formats.has(suffix[0])) ||
                (suffix[0] === 'device' &&
                    deviceToken.test(suffix[1] ?? '') &&
                    (suffix.length === 2 || (suffix.length === 3 && formats.has(suffix[2]))))
            )
                return key;
        }
    }
}
