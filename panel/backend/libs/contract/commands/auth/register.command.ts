import { z } from 'zod';

import { AUTH_ROUTES, REST_API } from '../../api';
import { getEndpointDetails } from '../../constants';

export namespace RegisterCommand {
    export const url = REST_API.AUTH.REGISTER;
    export const TSQ_url = url;

    export const endpointDetails = getEndpointDetails(
        AUTH_ROUTES.REGISTER,
        'post',
        'Register as superadmin',
        { scope: 'register', kind: 'write' },
    );

    export const RequestBodySchema = z.object({
        username: z.string().min(1).max(256).describe('Username of the user'),
        password: z
            .string()
            .min(24, 'Password must contain at least 24 characters')
            .max(1024)
            .regex(
                /^(?=.*?[A-Z])(?=.*?[a-z])(?=.*?[0-9]).{24,}$/,
                'Password must contain uppercase and lowercase letters and numbers, and be at least 24 characters long.',
            ),
        setupToken: z
            .string()
            .regex(/^[0-9a-f]{64}$/, 'Enter the 64-character administrator setup token.')
            .length(64)
            .meta({
                description: 'First administrator setup token from the running panel container',
                writeOnly: true,
            }),
    });

    export const ResponseSchema = z.object({
        response: z.object({
            accessToken: z.string(),
        }),
    });

    export type RequestBody = z.infer<typeof RequestBodySchema>;
    export type Response = z.infer<typeof ResponseSchema>;
}
