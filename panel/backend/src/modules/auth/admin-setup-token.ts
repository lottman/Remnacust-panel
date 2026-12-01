import { createHmac, timingSafeEqual } from 'node:crypto';

const SETUP_TOKEN_DOMAIN = 'remnacust:first-admin-setup:v1';

export function deriveAdminSetupToken(appSecret: string): string {
    return createHmac('sha256', appSecret).update(SETUP_TOKEN_DOMAIN).digest('hex');
}

export function isValidAdminSetupToken(token: unknown, appSecret: string): boolean {
    if (typeof token !== 'string' || token.length !== 64) {
        return false;
    }

    const candidate = Buffer.from(token, 'utf8');
    const expected = Buffer.from(deriveAdminSetupToken(appSecret), 'utf8');
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}
