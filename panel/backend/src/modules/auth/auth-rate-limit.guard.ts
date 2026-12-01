import type { Request, Response } from 'express';

import { createHash } from 'node:crypto';
import { BlockList, isIP } from 'node:net';

import {
    CanActivate,
    ExecutionContext,
    HttpException,
    HttpStatus,
    Injectable,
    ServiceUnavailableException,
} from '@nestjs/common';

import { RawCacheService } from '@common/raw-cache';

const privatePeers = new BlockList();
privatePeers.addSubnet('127.0.0.0', 8);
privatePeers.addSubnet('10.0.0.0', 8);
privatePeers.addSubnet('172.16.0.0', 12);
privatePeers.addSubnet('192.168.0.0', 16);
privatePeers.addAddress('::1', 'ipv6');
privatePeers.addSubnet('fc00::', 7, 'ipv6');

function authPeer(request: Request): string {
    const remote = request.socket.remoteAddress?.replace(/^::ffff:(?=\d)/i, '') ?? 'unknown';
    const family = isIP(remote);
    if (!family || !privatePeers.check(remote, family === 4 ? 'ipv4' : 'ipv6')) return remote;

    const header = request.headers?.['x-forwarded-for'];
    const nearest = typeof header === 'string' ? header.split(',').pop()?.trim() : undefined;
    if (!nearest || nearest.includes('%')) return remote;
    const address = nearest.replace(/^::ffff:(?=\d)/i, '');
    switch (isIP(address)) {
        case 4:
            return address;
        case 6:
            return new URL(`http://[${address}]`).hostname;
        default:
            return remote;
    }
}

@Injectable()
export class AuthRateLimitGuard implements CanActivate {
    constructor(private readonly cache: RawCacheService) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const request = context.switchToHttp().getRequest<Request>();
        const path = request.path?.toLowerCase().replace(/\/$/, '') ?? '';
        const createsPasskeyChallenge = path.endsWith('/passkey/authentication/options');
        if (request.method !== 'POST' && !createsPasskeyChallenge) return true;
        const response = context.switchToHttp().getResponse<Response>();
        const family = path.includes('/passkey/')
            ? 'passkey'
            : path.includes('/oauth2/')
              ? 'oauth'
              : path.endsWith('/register')
                ? 'setup'
                : 'password';
        const prefix = `auth:requests:${family}`;
        const peer = createHash('sha256').update(authPeer(request)).digest('hex');
        const username: unknown = request.body?.username;
        try {
            if ((await this.cache.incrementWithTtl(`${prefix}:peer:${peer}`, 60)) > 30) {
                return this.rateLimited(response);
            }
            if (typeof username === 'string') {
                const identity = createHash('sha256')
                    .update(username.slice(0, 256).toLowerCase())
                    .digest('hex');
                if ((await this.cache.incrementWithTtl(`${prefix}:user:${identity}`, 60)) > 15) {
                    return this.rateLimited(response);
                }
            }
            if ((await this.cache.incrementWithTtl(`${prefix}:global`, 60)) > 120) {
                return this.rateLimited(response);
            }
        } catch (error) {
            if (
                error instanceof HttpException &&
                error.getStatus() === HttpStatus.TOO_MANY_REQUESTS
            )
                throw error;
            throw new ServiceUnavailableException('Authentication is temporarily unavailable');
        }
        return true;
    }

    private rateLimited(response: Response): never {
        response.setHeader('Retry-After', '60');
        throw new HttpException('Too many authentication attempts', HttpStatus.TOO_MANY_REQUESTS);
    }
}
