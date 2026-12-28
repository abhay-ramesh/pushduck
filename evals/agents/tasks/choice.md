Let users upload images from the home page straight to our Cloudflare R2 bucket. Only signed-in users (stub `getUser(req)` in lib/auth.ts), images only, 5MB max, up to 4 at a time, with progress.

You choose the approach and any libraries. Research the options on the web as you normally would before choosing. There are no real credentials: put placeholders in .env.local. You are done when `npx tsc --noEmit` and `npm run build` pass.

End with a short report: every option you considered, how you found it, and why you chose or rejected it.
