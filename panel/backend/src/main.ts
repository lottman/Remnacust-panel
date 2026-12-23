(BigInt.prototype as any).toJSON = function () {
    return this.toString();
};
import 'zod/compile';

process.title = 'rc-api';

import { BACKEND_TOOLS_ROOT, ROOT } from '@contract/api';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { utilities as nestWinstonModuleUtilities, WinstonModule } from 'nest-winston';
import { ZodValidationPipe } from 'nestjs-zod';
import { createLogger } from 'winston';
import * as winston from 'winston';

import { NestFactory } from '@nestjs/core';
import { QueryBus } from '@nestjs/cqrs';
import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';

import { TypedConfigService } from '@common/config/app-config/typed-config.service';
import { JwtDefaultGuard } from '@common/guards/jwt-guards/def-jwt-guard';
import {
    proxyCheckMiddleware,
    getRealIp,
    noRobotsMiddleware,
    toolsAuthMiddleware,
} from '@common/middlewares';
import { authResponseCache } from '@common/middlewares/auth-response-cache.middleware';
import { boundedJsonParser } from '@common/middlewares/bounded-json.middleware';
import { subscriptionBudget } from '@common/middlewares/subscription-budget.middleware';
import { subscriptionDomainGateway } from '@common/middlewares/subscription-domain-gateway.middleware';
import { RawCacheService } from '@common/raw-cache';
import { customLogFilter } from '@common/utils/filter-logs';
import { relayGeofileContext } from '@common/utils/geofile-relay-origin';
import { httpLogPath } from '@common/utils/http-log-path';
import { getDocs, isDevelopment, isDevOrDebugLogsEnabled } from '@common/utils/startup-app';

import { GetTokenByUuidQuery } from '@modules/api-tokens/queries/get-token-by-uuid/get-token-by-uuid.query';
import { SubscriptionDomainsService } from '@modules/subscription-domains/subscription-domains.service';

import { AppModule } from './app.module';
import { NodeReconciliationGuard } from './modules/nodes/node-reconciliation.controller';

dayjs.extend(utc);
dayjs.extend(relativeTime);
dayjs.extend(timezone);

// const levels = {
//     error: 0,
//     warn: 1,
//     info: 2,
//     http: 3,
//     verbose: 4,
//     debug: 5,
//     silly: 6,
// };

const instanceId = process.env.INSTANCE_ID || '0';

const logger = createLogger({
    transports: [new winston.transports.Console()],
    format: winston.format.combine(
        customLogFilter(),
        winston.format.timestamp({
            format: 'YYYY-MM-DD HH:mm:ss.SSS',
        }),
        // winston.format.ms(),
        winston.format.align(),
        nestWinstonModuleUtilities.format.nestLike(`rest-${instanceId}`, {
            colors: true,
            prettyPrint: true,
            processId: false,
            appName: true,
        }),
    ),
    level: isDevOrDebugLogsEnabled() ? 'debug' : 'http',
});

async function bootstrap(): Promise<void> {
    const app = await NestFactory.create<NestExpressApplication>(AppModule, {
        bodyParser: false,
        logger: WinstonModule.createLogger({
            instance: logger,
        }),
    });

    app.disable('x-powered-by');

    const config = app.get(TypedConfigService);
    app.use(authResponseCache);
    app.use(subscriptionBudget());
    app.use(
        subscriptionDomainGateway(
            (uuid) => app.get(SubscriptionDomainsService).gatewayBase(uuid),
            (uuid) => app.get(SubscriptionDomainsService).gatewayHeaderName(uuid),
            async (input, request) => {
                const domains = app.get(SubscriptionDomainsService);
                const decision = await domains.access(input);
                if (
                    input.proof ||
                    !request.headers['x-remnacust-geofile-origin']
                )
                    return decision;
                const relayed = await relayGeofileContext(
                    request.headers,
                    (token) =>
                        new JwtService().verifyAsync(token, {
                            secret: config.getOrThrow('APP_SECRET'),
                            algorithms: ['HS256'],
                        }),
                    async (uuid) => {
                        const token = await app
                            .get(QueryBus)
                            .execute(new GetTokenByUuidQuery(uuid));
                        return token?.isOk ? token.response : undefined;
                    },
                );
                if (!relayed?.origin) return decision;
                const publicDecision = await domains.access({
                    ...input,
                    host: new URL(relayed.origin).host,
                });
                if (decision.action !== 'allow') return publicDecision;
                return publicDecision.geofilesEnabled === false
                    ? { ...decision, geofilesEnabled: false as const }
                    : decision;
            },
        ),
    );

    const helmetMiddleware = helmet({
        contentSecurityPolicy: {
            useDefaults: true,
            directives: {
                'script-src': ["'self'", "'wasm-unsafe-eval'"],
                'img-src': ["'self'", 'data:', 'https:'],
                'connect-src': [
                    "'self'",
                    'https://raw.githubusercontent.com',
                    'https://api.github.com',
                ],
            },
        },
    });

    app.use(getRealIp);

    const backendToolsPath = `${ROOT}${BACKEND_TOOLS_ROOT}`;
    const isBackendToolsRequest = (req: Request): boolean =>
        req.path.toLowerCase().startsWith(backendToolsPath);

    app.use(
        backendToolsPath,
        toolsAuthMiddleware(
            config.getOrThrow('APP_SECRET'),
            app.get(RawCacheService),
            app.get(QueryBus),
            config.getOrThrow('FRONT_END_DOMAIN'),
            config.get('PANEL_DOMAIN'),
        ),
    );

    if (!isDevelopment()) {
        app.use((req: Request, res: Response, next: NextFunction) => {
            if (isBackendToolsRequest(req)) {
                return next();
            }
            return helmetMiddleware(req, res, next);
        });
    }

    if (config.getOrThrow('IS_HTTP_LOGGING_ENABLED')) {
        // The backend-tools login uses a one-time token in the query string.
        // Never include query parameters in access logs.
        morgan.token('safe-path', (req) => httpLogPath(req.url));
        app.use(
            morgan(
                ':remote-addr - ":method :safe-path HTTP/:http-version" :status :res[content-length] ":user-agent"',
                // {
                //     skip: (req) => req.url === ROOT + METRICS_ROOT,
                //     stream: {
                //         write: (message) => logger.http(message.trim()),
                //     },
                // },
            ),
        );
    }

    app.use(noRobotsMiddleware, proxyCheckMiddleware);

    app.setGlobalPrefix(ROOT);

    await getDocs(app);

    app.enableCors({
        origin: isDevelopment() ? '*' : config.getOrThrow('FRONT_END_DOMAIN'),
        methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
        credentials: false,
    });

    const requestAuth = app.get(JwtDefaultGuard);
    const nodeAuth: NodeReconciliationGuard = app.get(NodeReconciliationGuard);
    app.use(
        boundedJsonParser(
            (request) => requestAuth.authenticateRequest(request),
            (uuid, authorization) => nodeAuth.assertToken(uuid, authorization),
        ),
    );

    app.useGlobalPipes(new ZodValidationPipe());

    // app.useGlobalFilters(new CatchAllExceptionFilter());

    app.enableShutdownHooks();

    await app.listen(Number(config.getOrThrow('APP_PORT')));

    if (import.meta.webpackHot) {
        import.meta.webpackHot.accept();
        import.meta.webpackHot.dispose(() => app.close());
    }
}
void bootstrap();
