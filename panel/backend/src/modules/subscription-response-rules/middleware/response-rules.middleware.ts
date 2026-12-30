import type { ISRRContext } from '../interfaces';

import { Request, Response, NextFunction } from 'express';

import { Injectable, NestMiddleware } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { JwtService } from '@nestjs/jwt';

import { TypedConfigService } from '@common/config/app-config';
import { HttpExceptionWithErrorCodeType } from '@common/exception/http-exeception-with-error-code.type';
import { runSubscriptionWork } from '@common/middlewares/subscription-budget.middleware';
import { configuredRegex } from '@common/utils/bounded-regex';
import { extractHwidHeaders } from '@common/utils/extract-hwid-headers/extract-hwid-headers.util';
import {
    relayGeofileContext,
    SUBSCRIPTION_DOMAIN_HEADER,
} from '@common/utils/geofile-relay-origin';
import { withGeofileOrigin, currentGeofileOrigin } from '@common/utils/geofile-request-context';
import { publicGeofileOrigin } from '@common/utils/public-geofile-origin';
import { truncateHeader } from '@common/utils/truncate-header.util';
import {
    ERRORS,
    RESPONSE_RULES_RESPONSE_TYPES,
    TRequestTemplateTypeKeys,
} from '@libs/contracts/constants';

import { GetTokenByUuidQuery } from '@modules/api-tokens/queries/get-token-by-uuid/get-token-by-uuid.query';
import { SubscriptionDomainsService } from '@modules/subscription-domains/subscription-domains.service';
import { GetCachedSubscriptionSettingsQuery } from '@modules/subscription-settings/queries/get-cached-subscrtipion-settings';
import { isExtendedClient } from '@modules/subscription-template/constants';

import { ResponseRulesMatcherService } from '../services/response-rules-matcher.service';

@Injectable()
export class ResponseRulesMiddleware implements NestMiddleware {
    constructor(
        private readonly queryBus: QueryBus,
        private readonly matcher: ResponseRulesMatcherService,
        private readonly config: TypedConfigService,
        private readonly domains: SubscriptionDomainsService,
    ) {}

    async use(
        req: { srrContext: ISRRContext; clientIp: string } & Request,
        res: Response,
        next: NextFunction,
    ) {
        try {
            await runSubscriptionWork(res, async () => {
                const relayed = await relayGeofileContext(
                    req.headers,
                    (token) =>
                        new JwtService().verifyAsync(token, {
                            secret: this.config.getOrThrow('APP_SECRET'),
                            algorithms: ['HS256'],
                        }),
                    async (uuid) => {
                        const token = await this.queryBus.execute(new GetTokenByUuidQuery(uuid));
                        return token?.isOk ? token.response : undefined;
                    },
                );
                if (req.headers[SUBSCRIPTION_DOMAIN_HEADER] !== undefined && !relayed?.domainUuid)
                    throw new HttpExceptionWithErrorCodeType(
                        ERRORS.FORBIDDEN.message,
                        ERRORS.FORBIDDEN.code,
                        ERRORS.FORBIDDEN.httpCode,
                    );
                const candidate = relayed?.origin ?? publicGeofileOrigin(req.headers.host);
                const origin =
                    currentGeofileOrigin() ??
                    (relayed?.domainUuid && this.domains
                        ? await this.domains.gatewayBase(relayed.domainUuid)
                        : this.domains
                          ? await this.domains.resolveOrigin(candidate)
                          : candidate);
                return withGeofileOrigin(origin, () => this.applyRules(req, res, next));
            });
        } catch (error) {
            next(error);
        }
    }

    private async applyRules(
        req: { srrContext: ISRRContext; clientIp: string } & Request,
        res: Response,
        next: NextFunction,
    ) {
        try {
            let overrideClientType: TRequestTemplateTypeKeys | undefined;

            const userAgent = truncateHeader(req.headers['user-agent']);

            const settingsEntity = await this.queryBus.execute(
                new GetCachedSubscriptionSettingsQuery(),
            );

            if (!settingsEntity || !settingsEntity.responseRules || !userAgent) {
                throw new HttpExceptionWithErrorCodeType(
                    ERRORS.FORBIDDEN.message,
                    ERRORS.FORBIDDEN.code,
                    ERRORS.FORBIDDEN.httpCode,
                );
            }

            const headersToAppend: Record<string, string | string[]> = {
                'x-remnawave-injected-short-uuid': req.params.shortUuid,
            };

            if (req.params.clientType) {
                overrideClientType = req.params.clientType as unknown as TRequestTemplateTypeKeys;
            }

            const result = await this.matcher.matchRules(
                settingsEntity.responseRules,
                {
                    ...req.headers,
                    ...headersToAppend,
                },
                overrideClientType,
            );

            if (!result.matched || !result.responseType) {
                throw new HttpExceptionWithErrorCodeType(
                    ERRORS.FORBIDDEN.message,
                    ERRORS.FORBIDDEN.code,
                    ERRORS.FORBIDDEN.httpCode,
                );
            }

            const ssrContext: ISRRContext = {
                headOnly: req.method === 'HEAD',
                userAgent,
                hwidHeaders: extractHwidHeaders(req),
                isExtendedClient: await this.resolveExtendedClients(
                    userAgent,
                    result.matchedRule?.responseModifications?.additionalExtendedClientsRegex,
                ),
                matchedResponseType: result.responseType,
                matchedRuleName: result.matchedRule?.name,
                ip: req.clientIp,
                subscriptionSettings: settingsEntity,
            };

            if (result.matchedRule && result.matchedRule.responseModifications) {
                const mods = result.matchedRule.responseModifications;

                if (mods.headers && !mods.applyHeadersToEnd) {
                    mods.headers.forEach((header) => {
                        res.setHeader(header.key, header.value);
                    });
                }

                if (mods.headers && mods.applyHeadersToEnd) {
                    ssrContext.headersToApply = Object.fromEntries(
                        mods.headers.map((header) => [header.key, header.value]),
                    );
                }

                if (mods.subscriptionTemplate) {
                    ssrContext.overrideTemplateName = mods.subscriptionTemplate;
                }
                if (mods.ignoreHostXrayJsonTemplate) {
                    ssrContext.ignoreHostXrayJsonTemplate = true;
                }
                if (mods.ignoreServeJsonAtBaseSubscription) {
                    ssrContext.ignoreServeJsonAtBaseSubscription = true;
                }

                if (mods.disableHwidCheck) {
                    ssrContext.disableHwidCheck = true;
                }

                if (mods.encryption) {
                    ssrContext.encryption = mods.encryption;
                }

                if (mods.excludeHostsByTags) {
                    ssrContext.excludeHostsByTags = new Set(mods.excludeHostsByTags);
                }

                if (mods.respondWithRemarks && mods.respondWithRemarks.length > 0) {
                    ssrContext.respondWithRemarks = mods.respondWithRemarks;
                }
            }

            switch (ssrContext.matchedResponseType) {
                case RESPONSE_RULES_RESPONSE_TYPES.BLOCK:
                    throw new HttpExceptionWithErrorCodeType(
                        ERRORS.FORBIDDEN.message,
                        ERRORS.FORBIDDEN.code,
                        ERRORS.FORBIDDEN.httpCode,
                    );

                case RESPONSE_RULES_RESPONSE_TYPES.STATUS_CODE_404:
                    throw new HttpExceptionWithErrorCodeType('Not Found', 'E404', 404);

                case RESPONSE_RULES_RESPONSE_TYPES.STATUS_CODE_451:
                    throw new HttpExceptionWithErrorCodeType(
                        'Unavailable For Legal Reasons',
                        'E451',
                        451,
                    );

                case RESPONSE_RULES_RESPONSE_TYPES.SOCKET_DROP:
                    res.socket?.destroy();
                    return;
                default:
                    break;
            }

            req.srrContext = ssrContext;

            next();
        } catch (error) {
            next(error);
        }
    }

    private async resolveExtendedClients(
        userAgent: string,
        clientRegexes: string[] | undefined,
    ): Promise<boolean> {
        if (isExtendedClient(userAgent)) {
            return true;
        }

        if (clientRegexes && clientRegexes.length > 0) {
            const deadline = Date.now() + 1000;
            for (const pattern of clientRegexes) {
                if (await configuredRegex.test(pattern, userAgent, '', deadline)) {
                    return true;
                }
            }
        }

        return false;
    }
}
