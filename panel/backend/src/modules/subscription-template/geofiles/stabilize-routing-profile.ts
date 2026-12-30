import { createHash } from 'node:crypto';

function downloadStem(title: string): string {
    let value = title.slice(0, 8192);
    if (value.startsWith('base64:')) {
        try {
            value = new TextDecoder('utf-8', { fatal: true }).decode(
                Buffer.from(value.slice(7), 'base64'),
            );
        } catch {
            return 'Subscription';
        }
    }
    const clean = value
        .normalize('NFC')
        .replace(/\{\{[^{}]*\}\}/g, '')
        .replace(/[^\p{L}\p{M}\p{N}\p{So}_-]+/gu, '-')
        .replace(/^[-_]+|[-_]+$/g, '');
    let stem = '';
    for (const char of clean) {
        const part = encodeURIComponent(char);
        if (stem.length + part.length > 106) break;
        stem += part;
    }
    return stem || 'Subscription';
}

function nameClientFiles(profile: Record<string, unknown>, title: string, prefix: string) {
    const stem = downloadStem(title);
    for (const [field, kind] of [
        ['Geoipurl', 'geoip'],
        ['Geositeurl', 'geosite'],
    ]) {
        const raw = profile[field];
        if (typeof raw !== 'string' || !raw.startsWith('https://')) continue;
        const url = new URL(raw);
        if (
            !/\/geofiles\/[a-f0-9]{34}\/(?:latest|[a-f0-9]{64}|bundles\/[A-Za-z0-9_-]{1,2732}\/bundle-[a-f0-9]{64})\.dat$/.test(
                url.pathname,
            )
        )
            continue;
        url.pathname += '/' + stem + '-' + kind + '.dat';
        profile[field] = url.href;
    }
    return (
        Buffer.byteLength(prefix + Buffer.from(JSON.stringify(profile)).toString('base64')) <= 3000
    );
}

export async function stabilizeRoutingProfile(
    header: string,
    intervalHours: number | undefined,
    revision: (
        key: string,
        fingerprint: string,
        minimum: number,
        fileVersion: string,
    ) => Promise<number | null>,
    credentialScope = '',
    sourceRevision?: string,
    downloadTitle?: string,
): Promise<string | undefined> {
    const match = /^(happ|incy):\/\/routing\/onadd\/(.+)$/.exec(header);
    if (!match || Buffer.byteLength(header) > 3000)
        throw new Error('Invalid generated routing profile');
    const profile = JSON.parse(Buffer.from(match[2], 'base64').toString('utf8'));
    const minimum = Number(profile.LastUpdated);
    if (
        !Number.isSafeInteger(minimum) ||
        minimum < 0 ||
        minimum >= 1e12 ||
        typeof profile.Name !== 'string'
    )
        throw new Error('Invalid generated routing revision');
    const fileVersion = createHash('sha256')
        .update(JSON.stringify([profile.Geoipurl, profile.Geositeurl, sourceRevision]))
        .digest('hex');
    if (downloadTitle) {
        const named = { ...profile, LastUpdated: '999999999999' };
        if (nameClientFiles(named, downloadTitle, match[1] + '://routing/onadd/'))
            Object.assign(profile, named);
    }
    delete profile.LastUpdated;
    const digest = (value: string) => createHash('sha256').update(value).digest('hex');
    const key = digest(JSON.stringify([match[1], profile.Name, credentialScope]));
    if (sourceRevision !== undefined && !/^[a-f0-9]{64}$/.test(sourceRevision))
        throw new Error('Invalid geofile source revision');
    const fingerprint = digest(
        JSON.stringify({ profile, intervalHours, ...(sourceRevision ? { sourceRevision } : {}) }),
    );
    const value = await revision(key, fingerprint, minimum, fileVersion);
    if (value === null) return undefined;
    if (!Number.isSafeInteger(value) || value < 0 || value >= 1e12)
        throw new Error('Invalid stored routing revision');
    profile.LastUpdated = String(value);
    const result = `${match[1]}://routing/onadd/${Buffer.from(JSON.stringify(profile)).toString('base64')}`;
    if (Buffer.byteLength(result) > 3000) throw new Error('Generated routing profile is too large');
    return result;
}
