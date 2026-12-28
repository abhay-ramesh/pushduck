import {
  DeleteObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import chalk from "chalk";
import { randomUUID } from "node:crypto";
import { CLI, emit, EXIT_FAILED, say } from "../utils/output";
import {
  explainStorageError,
  requireConfiguredProvider,
  resolveTarget,
  s3ClientFor,
  type ProviderCredentials,
  type ProviderType,
} from "../utils/provider-setup";
import { checkCors } from "./cors";

export interface TestOptions {
  provider?: ProviderType;
  /** Where the app is served from. */
  origin?: string[];
}

const DEV_ORIGIN = "http://localhost:3000";

/**
 * `pushduck test` — will an upload from the browser work?
 *
 * One answer for everything outside the app's own code: the key may write,
 * read and delete, and the bucket lets the browser in. Checking less and
 * saying "ok" is worse than no check, because scripts and agents stop there.
 *
 * @returns The exit code: 1 when an upload would fail
 */
export async function testCommand(options: TestOptions = {}): Promise<number> {
  const { provider, credentials } = await requireConfiguredProvider(
    options.provider,
  );
  say(
    `Using the ${provider} credentials for the bucket "${credentials.bucket}".\n`,
  );
  const about = { provider, bucket: credentials.bucket };

  const storage = await tryKey(credentials, provider);
  for (const { name, ok, detail } of storage) {
    const mark = ok ? chalk.green("✓") : chalk.red("✗");
    say(`${mark} ${name}${detail ? `  ${chalk.gray(detail)}` : ""}`);
  }
  const broken = storage.find(({ ok }) => !ok);
  if (broken) {
    const message = `The server cannot ${broken.name}: ${broken.detail}`;
    say(chalk.red("\nAn upload would fail."));
    emit({
      ok: false,
      ...about,
      storage,
      error: { code: "STORAGE_UNREACHABLE", message },
    });
    return EXIT_FAILED;
  }

  say();
  const origin = options.origin ?? [DEV_ORIGIN];
  const cors = await checkCors({ origin, provider, credentials });
  if (!cors.ok) {
    const message = `Uploads from ${origin.join(", ")} would fail: the bucket's CORS rules do not allow them, or could not be checked.`;
    if (!options.origin) {
      say(`If the app runs somewhere else: ${CLI} test --origin <url>`);
    }
    emit({
      ok: false,
      ...about,
      storage,
      cors,
      error: {
        code: "CORS_BLOCKED",
        message,
        ...(cors.fix ? { fix: cors.fix } : {}),
      },
    });
    return EXIT_FAILED;
  }

  emit({ ok: true, ...about, storage, cors });
  return 0;
}

interface StorageCheck {
  name: "write a file" | "read it back" | "delete it";
  ok: boolean;
  detail?: string;
}

/**
 * Does with a tiny object what an upload does with a file. Asking for the
 * bucket instead (`HeadBucket`) passes a read-only key, and fails a key that
 * may only touch objects, which is all pushduck needs.
 */
async function tryKey(
  credentials: ProviderCredentials,
  provider: ProviderType,
): Promise<StorageCheck[]> {
  const object = {
    Bucket: credentials.bucket,
    Key: `pushduck-test-${randomUUID()}.txt`,
  };
  const checks: StorageCheck[] = [];
  const attempt = async (
    name: StorageCheck["name"],
    request: () => Promise<unknown>,
  ) => {
    try {
      await request();
      checks.push({ name, ok: true });
      return true;
    } catch (error) {
      checks.push({
        name,
        ok: false,
        detail: explainStorageError(error, credentials),
      });
      return false;
    }
  };

  const client = s3ClientFor(resolveTarget(credentials, provider));
  const written = await attempt("write a file", () =>
    client.send(
      new PutObjectCommand({
        ...object,
        Body: "Written by `pushduck test`. Safe to delete.",
        ContentType: "text/plain",
      }),
    ),
  );
  if (!written) return checks;

  await attempt("read it back", () =>
    client.send(new HeadObjectCommand(object)),
  );
  const deleted = await attempt("delete it", () =>
    client.send(new DeleteObjectCommand(object)),
  );
  if (!deleted) {
    checks[checks.length - 1].detail +=
      ` ${object.Key} is still in the bucket.`;
  }
  return checks;
}
