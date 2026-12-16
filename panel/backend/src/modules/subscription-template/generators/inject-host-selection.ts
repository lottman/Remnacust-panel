import { randomInt } from 'node:crypto';
import { isIP } from 'node:net';

import type { TInjectHostsEntry } from '@libs/contracts/models';

interface Candidate {
    metadata: { uuid: string; tags: string[]; sourceAddressFamily?: 'ipv4' | 'ipv6' | 'dynamic' };
    address?: string;
}

export function uniqueHosts<T extends Candidate>(hosts: T[]): T[] {
    const seen = new Set<string>();
    return hosts.filter((host) => !seen.has(host.metadata.uuid) && !!seen.add(host.metadata.uuid));
}

export function selectPool<T extends Candidate>(
    type: 'uuids' | 'tags',
    values: string[],
    candidates: T[],
): T[] {
    if (type === 'tags') {
        const tags = new Set(values);
        return uniqueHosts(
            candidates.filter((host) => host.metadata.tags.some((tag) => tags.has(tag))),
        );
    }
    const byUuid = new Map(candidates.map((host) => [host.metadata.uuid, host]));
    return uniqueHosts(
        values.flatMap((uuid) => {
            const host = byUuid.get(uuid);
            return host ? [host] : [];
        }),
    );
}

export function filterPoolAddresses<T extends Candidate>(
    entry: TInjectHostsEntry,
    candidates: T[],
): T[] {
    if (entry.addressFamily && entry.addressFamily !== 'any') {
        const family = entry.addressFamily === 'ipv4' ? 4 : 6;
        candidates = candidates.filter(({ address, metadata }) => {
            if (
                metadata.sourceAddressFamily &&
                metadata.sourceAddressFamily !== entry.addressFamily
            )
                return false;
            if (typeof address !== 'string') return false;
            if (family === 4 && address.startsWith('[')) return false;
            const value =
                address.startsWith('[') && address.endsWith(']') ? address.slice(1, -1) : address;
            return !value.includes('%') && isIP(value) === family;
        });
    }
    return candidates;
}

// Randomness is request-local. Selection happens only after user access and visibility filtering.
export function selectInjectHosts<T extends Candidate>(
    entry: TInjectHostsEntry,
    candidates: T[],
    pick = randomInt,
    retainAll = false,
): T[] {
    candidates = filterPoolAddresses(entry, candidates);
    const selector = entry.selector;
    const type = selector.type === 'tags' ? 'tags' : 'uuids';
    if (entry.mode === 'group') {
        const groups = Object.values(selector.groups ?? {});
        if (retainAll) return selectPool(type, groups.flat(), candidates);
        const populated = groups
            .map((values) => selectPool(type, values, candidates))
            .filter((group) => group.length > 0);
        return populated.length ? populated[pick(populated.length)] : [];
    }
    const pool =
        selector.type === 'uuids' || selector.type === 'tags'
            ? selectPool(selector.type, selector.values ?? [], candidates)
            : selector.groups
              ? selectPool('uuids', Object.values(selector.groups).flat(), candidates)
              : uniqueHosts(candidates);
    if (retainAll || entry.mode !== 'random') return pool;
    const count = Math.min(selector.expected ?? 0, pool.length);
    for (let index = 0; index < count; index++) {
        const chosen = index + pick(pool.length - index);
        [pool[index], pool[chosen]] = [pool[chosen], pool[index]];
    }
    return pool.slice(0, count);
}
