import { deriveAdminSetupToken } from '../modules/auth/admin-setup-token';

const appSecret = process.env.APP_SECRET;
if (!appSecret) {
    process.stderr.write('APP_SECRET is required. Run this command inside the panel container.\n');
    process.exitCode = 1;
} else {
    process.stdout.write(deriveAdminSetupToken(appSecret) + '\n');
}
