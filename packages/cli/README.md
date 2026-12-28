# @pushduck/cli

[![NPM Version](https://img.shields.io/npm/v/@pushduck/cli?style=flat&colorA=18181B&colorB=374151)](https://www.npmjs.com/package/@pushduck/cli)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat&colorA=18181B&colorB=F59E0B)](https://opensource.org/licenses/MIT)

Sets up [pushduck](https://pushduck.org) file uploads in a Next.js app, and checks the storage behind them: AWS S3, Cloudflare R2, DigitalOcean Spaces, MinIO, Neon and Google Cloud Storage.

```bash
npx @pushduck/cli@latest init
```

It writes the upload route, the storage config, a typed client and an example page, installs `pushduck`, and offers to let your site upload to the bucket. Until you connect your own sign-in check, the route refuses uploads in production.

| Command            | What it does                                                   |
| ------------------ | -------------------------------------------------------------- |
| `init`             | Add uploads to a Next.js app                                   |
| `test`             | Check that the credentials reach the bucket                    |
| `cors check`       | Check that browsers may upload to the bucket from your origins |
| `cors apply`       | Allow them, keeping the bucket's other rules                   |
| `add-route <name>` | Add a route to the app's upload router                         |
| `add <components>` | Add UI components through shadcn                               |

`test` and `cors` work in any project that keeps its credentials in the environment, `.env.local` or `.env`.

## Without a terminal

In CI, in a script or in a coding agent, nothing is asked. A command uses its default, or stops and names the flag it needs.

```bash
npx @pushduck/cli@latest init --provider cloudflare-r2 --bucket uploads --json
```

- `--json` prints one JSON document on stdout, and everything else on stderr.
- `init --dry-run` lists every file it would write, and writes none.
- Exit codes: `0` done, `1` it did not work, `2` different arguments are needed.

Every flag is in the [CLI reference](https://pushduck.org/docs/api/cli) and in `--help`.

## License

MIT
