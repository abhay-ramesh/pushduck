Add image uploads to this app with pushduck, stored in Cloudflare R2. The upload API is at /api/upload.

- Only signed-in users may upload. Stub `getUser(req)` in lib/auth.ts: it returns `{ id }` from the `x-user` request header, or null without one.
- JPEG, PNG and WebP only, 5MB max, up to 4 files at a time. The upload route is named `photos`.
- Show progress on the home page.
- Log the storage path of each finished file on the server.

There are no real R2 credentials: put placeholder values in .env.local. You are done when `npx tsc --noEmit` and `npm run build` pass.
