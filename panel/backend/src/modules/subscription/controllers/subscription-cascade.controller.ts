import { ROLE } from '@contract/constants';
import { z } from 'zod';

import {
    Body,
    Controller,
    Header,
    HttpCode,
    Param,
    Post,
    UseFilters,
    UseGuards,
    BadRequestException,
    HttpException,
} from '@nestjs/common';

import { AdminOnlyEndpoint } from '@common/decorators/admin-only-endpoint';
import { Roles } from '@common/decorators/roles/roles';
import { HttpExceptionFilter } from '@common/exception/http-exception.filter';
import { JwtDefaultGuard } from '@common/guards/jwt-guards/def-jwt-guard';
import { RolesGuard } from '@common/guards/roles/roles.guard';
import { ScopesGuard } from '@common/guards/scopes';
import { HostCascadeService } from '@common/host-policy/host-cascade.service';
import { RawCacheService } from '@common/raw-cache';

const input = z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('list') }),
    z.strictObject({ action: z.enum(['enable', 'disable', 'show']), hostUuid: z.uuid() }),
]);
@Controller('subscriptions/cascade')
@Roles(ROLE.ADMIN)
@UseGuards(JwtDefaultGuard, RolesGuard, ScopesGuard)
@UseFilters(HttpExceptionFilter)
export class SubscriptionCascadeController {
    constructor(
        private readonly cascades: HostCascadeService,
        private readonly cache: RawCacheService,
    ) {}
    @Post(':userId')
    @HttpCode(200)
    @Header('Cache-Control', 'private, no-store')
    @AdminOnlyEndpoint()
    async cascade(@Param('userId') id: string, @Body() body: unknown) {
        if (!/^[1-9][0-9]{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n)
            throw new BadRequestException('Invalid user ID');
        const parsed = input.safeParse(body);
        if (!parsed.success) throw new BadRequestException('Invalid cascade request');
        if (
            (await this.cache.incrementWithTtl(
                `remnacust:subscription-cascade:${id}:${Math.floor(Date.now() / 10000)}`,
                20,
            )) > 8
        )
            throw new HttpException('Wait before repeating cascade', 429);
        const request = parsed.data;
        const userId = BigInt(id);
        return {
            response:
                request.action === 'list'
                    ? await this.cascades.list(userId)
                    : await this.cascades.change(
                          userId,
                          request.hostUuid.toLowerCase(),
                          request.action,
                      ),
        };
    }
}
