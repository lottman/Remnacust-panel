import { Logger } from '@nestjs/common';
import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';

import { UsersService } from '@modules/users/users.service';

import { RevokeUserSubscriptionCommand } from './revoke-user-subscription.command';

@CommandHandler(RevokeUserSubscriptionCommand)
export class RevokeUserSubscriptionHandler implements ICommandHandler<RevokeUserSubscriptionCommand> {
    public readonly logger = new Logger(RevokeUserSubscriptionHandler.name);

    constructor(private readonly usersService: UsersService) {}

    async execute(command: RevokeUserSubscriptionCommand) {
        try {
            const result = await this.usersService.revokeUserSubscription(command.userId);
            if (!result.isOk) throw new Error('Could not revoke user subscription');
        } catch (error: unknown) {
            this.logger.error(error);
            throw error;
        }
    }
}
