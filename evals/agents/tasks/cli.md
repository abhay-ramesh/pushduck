Set up pushduck in this project using its CLI (npx @pushduck/cli), for Cloudflare R2. Then add a second upload route for PDFs up to 10MB, named `documents`, with the CLI. Only signed-in users may upload: stub `getUser(req)` in lib/auth.ts, which returns `{ id }` from the `x-user` request header, or null without one. Then use the CLI to check the setup.

There are no real credentials: put placeholder values in .env.local. You are done when `npx tsc --noEmit` and `npm run build` pass.
