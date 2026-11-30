"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ResolveUserCommand = void 0;
const zod_1 = require("zod");
const api_1 = require("../../api");
const constants_1 = require("../../constants");
var ResolveUserCommand;
(function (ResolveUserCommand) {
    ResolveUserCommand.url = api_1.REST_API.USERS.RESOLVE;
    ResolveUserCommand.TSQ_url = ResolveUserCommand.url;
    ResolveUserCommand.endpointDetails = (0, constants_1.getEndpointDetails)(api_1.USERS_ROUTES.RESOLVE, 'post', 'Resolve a user', { scope: 'resolve', kind: 'read' }, 'Resolve a user by ID, Short UUID, username or a subscription URL on a registered primary or CDN domain. Exactly one field must be provided.');
    ResolveUserCommand.RequestBodySchema = zod_1.z
        .object({
        id: zod_1.z.number().optional(),
        shortUuid: zod_1.z.string().optional(),
        username: zod_1.z.string().optional(),
        subscriptionUrl: zod_1.z.string().trim().min(1).max(4096).optional(),
    })
        .refine((data) => {
        const provided = [data.id, data.shortUuid, data.username, data.subscriptionUrl].filter((v) => v !== undefined);
        return provided.length === 1;
    }, {
        error: 'Exactly one of id, shortUuid, username or subscriptionUrl must be provided',
    });
    ResolveUserCommand.ResponseSchema = zod_1.z.object({
        response: zod_1.z.object({
            id: zod_1.z.number(),
            username: zod_1.z.string(),
            shortUuid: zod_1.z.string(),
        }),
    });
})(ResolveUserCommand || (exports.ResolveUserCommand = ResolveUserCommand = {}));
