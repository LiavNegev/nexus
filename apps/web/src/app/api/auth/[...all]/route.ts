import { getAuth } from "@/lib/auth";

// better-auth serves sign-in, sign-out and session endpoints under /api/auth/*.
const handle = (request: Request) => getAuth().handler(request);

export { handle as GET, handle as POST };
