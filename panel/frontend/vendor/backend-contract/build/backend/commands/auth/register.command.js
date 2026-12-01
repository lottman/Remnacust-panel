"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RegisterCommand = void 0;
const zod_1 = require("zod");
const api_1 = require("../../api");
const constants_1 = require("../../constants");
var RegisterCommand;
(function (RegisterCommand) {
    RegisterCommand.url = api_1.REST_API.AUTH.REGISTER;
    RegisterCommand.TSQ_url = RegisterCommand.url;
    RegisterCommand.endpointDetails = (0, constants_1.getEndpointDetails)(api_1.AUTH_ROUTES.REGISTER, 'post', 'Register as superadmin', { scope: 'register', kind: 'write' });
    RegisterCommand.RequestBodySchema = zod_1.z.object({
        username: zod_1.z.string().min(1).max(256).describe('Username of the user'),
        password: zod_1.z
            .string()
            .min(24, 'Password must contain at least 24 characters')
            .max(1024)
            .regex(/^(?=.*?[A-Z])(?=.*?[a-z])(?=.*?[0-9]).{24,}$/, 'Password must contain uppercase and lowercase letters and numbers, and be at least 24 characters long.'),
        setupToken: zod_1.z
            .string()
            .regex(/^[0-9a-f]{64}$/, 'Enter the 64-character administrator setup token.')
            .length(64)
            .meta({
            description: 'First administrator setup token from the running panel container',
            writeOnly: true,
        }),
    });
    RegisterCommand.ResponseSchema = zod_1.z.object({
        response: zod_1.z.object({
            accessToken: zod_1.z.string(),
        }),
    });
})(RegisterCommand || (exports.RegisterCommand = RegisterCommand = {}));
