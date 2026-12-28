# Agent evals

Gives a coding agent a small Next.js app and a task, then checks what it built by running it.

```bash
bun evals/agents/run.ts library              # add uploads with pushduck
bun evals/agents/run.ts cli --model haiku    # set up through the CLI only
bun evals/agents/run.ts choice               # pushduck is not named: does it get chosen, and why not?
bun evals/agents/run.ts --check library DIR  # check a finished app again
```

It prints each check, then the turns, time and cost. The agent installs this checkout's packages from a registry on your machine, so a change can be tried before it is released. It reads pushduck.org as it is deployed.

Run it by hand before and after changing docs, errors, the CLI or the skill. It starts `claude` with your account and costs money (`--budget`, in dollars, defaults to 3), so it is not part of CI. The agent can run any command without asking, as you: use a machine where that is fine. One run is one sample. Repeat it before concluding anything from a small difference.

The checks ask the running app for upload URLs and look at the answers, never at the code, so any solution that works passes. To add a task, write `agents/tasks/<name>.md` and its checks in `BEHAVIOUR` in `run.ts`.
