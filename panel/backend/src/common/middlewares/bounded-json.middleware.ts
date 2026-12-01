import { json, type Request, type RequestHandler } from 'express';

import {
    HttpException,
    InternalServerErrorException,
    Logger,
    PayloadTooLargeException,
    ServiceUnavailableException,
} from '@nestjs/common';

import { ROLE } from '@libs/contracts/constants';

import type { IJWTAuthPayload } from '@modules/auth/interfaces';

import { hasRequestBody, rejectRequest } from './reject-request';

const inPath = (path: string, root: string) => path === root || path.startsWith(root + '/');
const logger = new Logger('PreParseAuth');
const STANDARD_JSON_BYTES = 8 * 1024 * 1024;
const MAX_ACTIVE_LARGE_JSON = 2;
const largeConfigurationRoutes = new Map([
    ['/api/config-profiles', 'config-profiles'],
    ['/api/subscription-templates', 'subscription-template'],
]);

function canUseLargeJson(request: Request, path: string): boolean {
    const user = request.user as IJWTAuthPayload | undefined;
    if (user?.role === ROLE.ADMIN) return true;
    const resource = largeConfigurationRoutes.get(path.replace(/\/$/, ''));
    if (user?.role !== ROLE.API || !resource) return false;
    const { method } = request;
    if (method !== 'POST' && method !== 'PATCH') return false;
    const scopes = user.scopes ?? [];
    if (scopes.includes('*') || scopes.includes(`${resource}:*`)) return true;
    const action = method === 'POST' ? 'create' : 'update';
    const canWrite =
        scopes.includes(`${resource}:write`) || scopes.includes(`${resource}:${action}`);
    const canRead = scopes.includes(`${resource}:read`) || scopes.includes(`${resource}:get`);
    return canWrite && (method === 'POST' || canRead);
}

export function boundedJsonParser(
    authenticate: (request: Request) => Promise<void>,
    authenticateNode?: (uuid: string, authorization: string | undefined) => void,
): RequestHandler {
    const authParser = json({ limit: '64kb', inflate: false });
    const accessParser = json({ limit: '16kb', inflate: false });
    const nodeParser = json({ limit: 1024, inflate: false });
    const standardParser = json({ limit: STANDARD_JSON_BYTES, inflate: false });
    const largeParser = json({ limit: '100mb', inflate: false });
    let activeLargeJson = 0;
    return async (request, response, next) => {
        if (!hasRequestBody(request)) return next();
        const path = request.path.toLowerCase();
        const access = path === '/api/sub/domains/access' || path === '/api/sub/domains/access/';
        if (inPath(path, '/api/sub') && !access) {
            return rejectRequest(
                request,
                response,
                new PayloadTooLargeException('Request body is not allowed'),
            );
        }
        if (inPath(path, '/api/auth')) return authParser(request, response, next);
        try {
            if (request.method === 'POST' && authenticateNode) {
                const node =
                    /^\/api\/nodes\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/reconcile\/?$/.exec(
                        path,
                    );
                if (node) {
                    authenticateNode(node[1], request.headers.authorization);
                    return nodeParser(request, response, next);
                }
            }
            if (!inPath(path, '/api/backend-tools')) await authenticate(request);
        } catch (error) {
            if (!(error instanceof HttpException)) {
                const code = (error as { code?: unknown } | null)?.code;
                logger.error({
                    message: 'Request authentication failed before body parsing',
                    type: error instanceof Error ? error.name.slice(0, 64) : 'UnknownError',
                    ...(typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code) ? { code } : {}),
                });
            }
            return rejectRequest(
                request,
                response,
                error instanceof HttpException ? error : new InternalServerErrorException(),
            );
        }
        if (access) return accessParser(request, response, next);
        if (!request.is('application/json')) return next();

        const length = Number(request.headers['content-length']);
        const large =
            request.headers['transfer-encoding'] !== undefined || length > STANDARD_JSON_BYTES;
        if (!large) return standardParser(request, response, next);
        if (inPath(path, '/api/backend-tools') || !canUseLargeJson(request, path)) {
            if (length > STANDARD_JSON_BYTES) {
                return rejectRequest(request, response, new PayloadTooLargeException());
            }
            return standardParser(request, response, next);
        }
        if (activeLargeJson >= MAX_ACTIVE_LARGE_JSON) {
            response.setHeader('Retry-After', '1');
            return rejectRequest(request, response, new ServiceUnavailableException());
        }
        activeLargeJson++;
        const release = () => {
            activeLargeJson--;
            response.removeListener('finish', release);
            response.removeListener('close', release);
        };
        response.once('finish', release);
        response.once('close', release);
        return largeParser(request, response, next);
    };
}
