import { AsyncLocalStorage } from 'node:async_hooks';

const origins = new AsyncLocalStorage<string | undefined>();
const delivery = new AsyncLocalStorage<false>();

export function withoutDomainGeofiles<T>(operation: () => T): T {
    return delivery.run(false, operation);
}

export function domainGeofilesEnabled(): boolean {
    return delivery.getStore() !== false;
}
export function withGeofileOrigin<T>(origin: string | undefined, operation: () => T): T {
    return origins.run(origin, operation);
}
export function requestGeofileBase(fallback: string): string {
    const origin = origins.getStore();
    return origin ? origin + '/geofiles/' : fallback;
}
export function currentGeofileOrigin(): string | undefined {
    return origins.getStore();
}
