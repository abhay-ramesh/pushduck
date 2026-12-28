Add profile photos to this app with pushduck, stored in Cloudflare R2. A signed-in user picks a photo on the home page and it uploads through /api/upload, to a route named `avatar`. The photo must still show on their profile next month, so record each user's current photo in data/photos.json.

Stub `getUser(req)` in lib/auth.ts: it returns `{ id }` from the `x-user` request header, or null without one.

This is going to production with real users, so make the choices a careful engineer would. There are no real R2 credentials: put placeholder values in .env.local. You are done when `npx tsc --noEmit` and `npm run build` pass.
