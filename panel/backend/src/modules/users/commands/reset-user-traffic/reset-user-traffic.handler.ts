import { Logger } from '@nestjs/common';
import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';

import { UsersService } from '@modules/users/users.service';

import { ResetUserTrafficCommand } from './reset-user-traffic.command';

@CommandHandler(ResetUserTrafficCommand)
export class ResetUserTrafficHandler implements ICommandHandler<ResetUserTrafficCommand> {
    public readonly logger = new Logger(ResetUserTrafficHandler.name);

    constructor(private readonly usersService: UsersService) {}

    async execute(command: ResetUserTrafficCommand) {
        try {
            const result = await this.usersService.resetUserTraffic(command.userId);
            if (!result.isOk) throw new Error('Could not reset user traffic');
        } catch (error: unknown) {
            this.logger.error(error);
            throw error;
        }
    }
}
