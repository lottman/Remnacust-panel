import { NextFunction, Request, Response } from 'express';
import morgan from 'morgan';
import { isIP } from 'node:net';

morgan.token('remote-addr', (req: { clientIp: string } & Request) => {
    return req.clientIp;
});

export const getRealIp = function (
    req: { clientIp: string } & Request,
    res: Response,
    next: NextFunction,
) {
    const candidates = [req.ip, req.socket.remoteAddress];
    req.clientIp =
        candidates
            .map((address) => address?.replace(/^::ffff:(?=\d)/i, ''))
            .find((address) => address && !address.includes('%') && isIP(address)) ?? '0.0.0.0';

    next();
};
