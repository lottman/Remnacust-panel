import { Prisma } from '@prisma/client';

import { ERRORS } from '@libs/contracts/constants';

export function userCreateConflict(error: unknown) {
    if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002' ||
        error.meta?.modelName !== 'Users'
    )
        return;

    const adapter = error.meta.driverAdapterError;
    const cause = adapter && typeof adapter === 'object' && 'cause' in adapter && adapter.cause;
    const constraint =
        cause &&
        typeof cause === 'object' &&
        'kind' in cause &&
        cause.kind === 'UniqueConstraintViolation' &&
        (!('table' in cause) || cause.table == null || cause.table === 'users') &&
        'constraint' in cause &&
        cause.constraint;
    const target = error.meta.target;
    const fields =
        constraint && typeof constraint === 'object' && 'fields' in constraint
            ? constraint.fields
            : target;
    const field = Array.isArray(fields) && fields.length === 1 ? fields[0] : undefined;
    const index =
        constraint && typeof constraint === 'object' && 'index' in constraint
            ? constraint.index
            : undefined;

    if (field === 'username' || index === 'users_username_key')
        return ERRORS.USER_USERNAME_ALREADY_EXISTS;
    if (field === 'shortUuid' || field === 'short_uuid' || index === 'users_short_uuid_key')
        return ERRORS.USER_SHORT_UUID_ALREADY_EXISTS;
    if (field === 'subscriptionUuid' || field === 'subscription_uuid')
        return ERRORS.USER_SUBSCRIPTION_UUID_ALREADY_EXISTS;
}
