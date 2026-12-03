import { createAuthClient } from "better-auth/react";
import { twoFactorClient } from "better-auth/client/plugins";

// The login form sends people to /login/two-factor itself (it needs ?next=), so no
// onTwoFactorRedirect handler here.
export const authClient = createAuthClient({ plugins: [twoFactorClient()] });
