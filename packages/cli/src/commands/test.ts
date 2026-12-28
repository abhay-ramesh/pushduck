import chalk from "chalk";
import { emit, EXIT_FAILED, say } from "../utils/output";
import {
  requireConfiguredProvider,
  testConnection,
  type ProviderType,
} from "../utils/provider-setup";

export interface TestOptions {
  provider?: ProviderType;
}

/**
 * `pushduck test` — do the configured credentials reach the bucket?
 *
 * @returns The exit code: 1 when they do not
 */
export async function testCommand(options: TestOptions = {}): Promise<number> {
  const { provider, credentials } = await requireConfiguredProvider(
    options.provider,
  );
  say(`Using the ${provider} credentials.`);

  const connection = await testConnection(credentials, provider);
  emit({
    ok: connection.ok,
    provider,
    bucket: credentials.bucket,
    ...(connection.ok
      ? {}
      : {
          error: { code: "STORAGE_UNREACHABLE", message: connection.reason },
        }),
  });
  if (!connection.ok) return EXIT_FAILED;

  say(chalk.green("The server can use the bucket."));
  say(
    "Browser uploads also need CORS: npx @pushduck/cli@latest cors check --origin http://localhost:3000",
  );
  return 0;
}
