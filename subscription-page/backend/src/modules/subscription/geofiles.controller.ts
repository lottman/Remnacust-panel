import type { AxiosResponse } from 'axios';
import type { Request, Response } from 'express';
import type { Readable } from 'node:stream';

import { isAxiosError } from 'axios';
import { pipeline } from 'node:stream/promises';

import {
    BadGatewayException,
    Controller,
    Get,
    NotFoundException,
    Param,
    Query,
    Req,
    Res,
} from '@nestjs/common';

import { AxiosService } from '@common/axios/axios.service';

import { subscriptionDomainRequestHeaders } from '../../common/utils/subscription-domain-context';

@Controller('geofiles')
export class GeofilesController {
    constructor(private readonly axios: AxiosService) {}

    @Get([':id/bundles/:selection/:filename', ':id/bundles/:selection/:filename/:downloadName'])
    async bundleDownload(
        @Param('id') id: string,
        @Param('filename') filename: string,
        @Param('selection') selection: string,
        @Req() request: Request,
        @Res() response: Response,
        @Query('revision') revision?: string,
        @Param('downloadName') downloadName?: string,
    ) {
        if (!filename.startsWith('bundle-')) throw new NotFoundException();
        return this.download(id, filename, selection, request, response, revision, downloadName);
    }

    @Get([':id/:filename', ':id/:filename/:downloadName'])
    async download(
        @Param('id') id: string,
        @Param('filename') filename: string,
        @Query('selection') selection: unknown,
        @Req() request: Request,
        @Res() response: Response,
        @Query('revision') revision?: string,
        @Param('downloadName') downloadName?: string,
    ) {
        let disposition: string | undefined;
        if (downloadName !== undefined) {
            if (
                !/^(?:latest|(?:bundle-)?[a-f0-9]{64})\.dat$/.test(filename) ||
                typeof downloadName !== 'string' ||
                downloadName.length > 128 ||
                !/^[\p{L}\p{M}\p{N}\p{So}_-]+-geo(?:ip|site)\.dat(?:\.sha256)?$/u.test(downloadName)
            )
                throw new NotFoundException();
            if (downloadName.endsWith('.sha256')) filename += '.sha256';
            const suffix =
                filename.endsWith('.sha256') ||
                (typeof revision === 'string' && revision.endsWith('.sha256'))
                    ? '.sha256'
                    : '';
            const name = downloadName.replace(/\.sha256$/, '') + suffix;
            const ascii = name.replace(/[^A-Za-z0-9_.-]+/g, '_');
            disposition =
                "attachment; filename*=UTF-8''" +
                encodeURIComponent(name) +
                '; filename="' +
                ascii +
                '"';
        }
        if (
            typeof revision === 'string' &&
            revision.endsWith('.sha256') &&
            !filename.endsWith('.sha256')
        )
            filename += '.sha256';
        if (
            !/^[0-9a-f]{34}$/.test(id) ||
            !/^(?:[0-9a-f]{64}\.(?:dat|srs|json|yaml|txt)(?:\.sha256)?|latest\.(?:dat|srs|json|yaml|txt)(?:\.sha256)?|rules-[A-Za-z0-9_-]{1,2732}\.[a-f0-9]{64}\.(?:json|yaml)|bundle-[a-f0-9]{64}\.dat(?:\.sha256)?)$/.test(
                filename,
            )
        )
            throw new NotFoundException();
        if (
            filename.startsWith('bundle-') &&
            (typeof selection !== 'string' || !/^[A-Za-z0-9_-]{1,2732}$/.test(selection))
        )
            throw new NotFoundException();
        const head = request.method === 'HEAD';
        const abort = new AbortController();
        const requestedTag = request.headers['if-none-match'];
        const conditionalTag =
            typeof requestedTag === 'string' && requestedTag.length <= 8192
                ? requestedTag
                : undefined;
        const cacheControl = /^[a-f0-9]{64}\./.test(filename)
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=0, must-revalidate';
        const disconnected = () => {
            if (!response.writableFinished) abort.abort();
        };
        response.once('close', disconnected);
        let upstream: AxiosResponse<Readable> | undefined;
        try {
            // Fixed trusted upstream; neither target URL nor headers come from the client.
            upstream = await this.axios.geofileAxiosInstance.request<Readable>({
                method: head ? 'HEAD' : 'GET',
                url: `/api/sub/geofiles/${id}/${filename}`,
                responseType: 'stream',
                // Axios also enforces maxContentLength on streams. The
                // subscription JSON cap is smaller than a valid DAT bundle.
                maxContentLength: 64 * 1024 * 1024,
                params: filename.startsWith('bundle-') ? { selection } : undefined,
                maxRedirects: 0,
                signal: abort.signal,
                timeout: 30_000,
                headers: {
                    ...subscriptionDomainRequestHeaders(),
                    'Accept-Encoding': 'identity',
                    'If-None-Match': conditionalTag,
                },
                decompress: false,
                validateStatus: (status) => status === 200 || status === 304,
            });
            if (upstream.status === 200) {
                const encoding = String(upstream.headers['content-encoding'] ?? '')
                    .trim()
                    .toLowerCase();
                const mediaType = String(upstream.headers['content-type'] ?? '')
                    .split(';', 1)[0]
                    .trim()
                    .toLowerCase();
                if (
                    (encoding && encoding !== 'identity') ||
                    mediaType === 'text/html' ||
                    mediaType === 'application/xhtml+xml'
                )
                    throw new BadGatewayException();
            }
            const upstreamTag = upstream.headers.etag;
            const etag =
                typeof upstreamTag === 'string' && /^"[a-f0-9]{64}"$/.test(upstreamTag)
                    ? upstreamTag
                    : undefined;
            if (etag) response.set('ETag', etag);
            if (
                upstream.status === 304 ||
                (conditionalTag && conditionalTag.replace(/^W\//, '') === etag)
            ) {
                upstream.data.destroy();
                response.set('Cache-Control', cacheControl);
                return response.status(304).end();
            }
            const size = Number(upstream.headers['content-length']);
            if (!Number.isSafeInteger(size) || size < 1 || size > 64 * 1024 * 1024) {
                upstream.data.destroy();
                throw new NotFoundException();
            }
            response.set({
                'Content-Type': filename.endsWith('.sha256')
                    ? 'text/plain; charset=utf-8'
                    : 'application/octet-stream',
                'Content-Length': String(size),
                'Content-Disposition': disposition ?? `attachment; filename="${filename}"`,
                'Cache-Control': cacheControl,
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': "default-src 'none'; sandbox",
            });
            await pipeline(upstream.data, response, { signal: abort.signal });
        } catch (error) {
            abort.abort();
            upstream?.data.destroy();
            upstream?.request?.destroy?.();
            if (isAxiosError(error)) {
                error.response?.data?.destroy?.();
                error.request?.destroy?.();
            }
            const transient =
                error instanceof BadGatewayException ||
                (isAxiosError(error) &&
                    (!error.response ||
                        error.response.status >= 500 ||
                        error.response.status === 408 ||
                        error.response.status === 429));
            if (!response.headersSent && !response.destroyed) {
                response.set('Cache-Control', 'no-store');
                if (transient) response.set('Retry-After', '2');
                response.status(transient ? 503 : 404).end();
            } else if (!response.writableFinished) response.destroy();
        } finally {
            response.off('close', disconnected);
        }
    }
}
