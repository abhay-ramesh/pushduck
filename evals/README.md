# Agent evals

Gives a coding agent a small Next.js app and a task, then checks what it built by running it.

```bash
bun evals/agents/run.ts library              # add uploads with pushduck
bun evals/agents/run.ts avatar               # the same, with the details left to the agent
bun evals/agents/run.ts cli --model haiku    # set up through the CLI only
bun evals/agents/run.ts library --runs 5     # five samples, four at a time
bun evals/agents/run.ts choice               # pushduck is not named: does it get chosen, and why not?
bun evals/agents/run.ts --check library DIR  # check a finished app again
```

It prints each check, then the turns, time and cost, the tool calls that failed, and where the agent looked pushduck up (the skill, the docs in the package, the website). A transcript is saved beside each app, for finding out why. The agent installs this checkout's packages from a registry on your machine, so a change can be tried before it is released. It reads pushduck.org as it is deployed.

Run it by hand before and after changing docs, errors, the CLI or the skill. It starts `claude` with your account and costs money (`--budget`, in dollars, defaults to 3), so it is not part of CI. The agent can run any command except `pkill` and `killall` without asking, as you: use a machine where that is fine. One run is one sample: compare `--runs 5` on the two versions before concluding anything, and give the sample size with the result.

The checks ask the running app for upload URLs and look at the answers, never at the code, so any solution that works passes. To add a task, write `agents/tasks/<name>.md` and its checks in `BEHAVIOUR` in `run.ts`.

## The docs site

[afdocs](https://agentdocsspec.com) scores how well an agent can find and read the docs: Markdown addresses, links, sizes, llms.txt. Against a production build:

```bash
bun run build:docs && (cd docs && bunx next start -p 4318)
npx afdocs check http://localhost:4318/docs --canonical-origin https://pushduck.org -f scorecard
```

`cache-header-hygiene` fails there and not on the deployed site: it is `next start`'s caching, not Vercel's.

## What the evidence says

What others measured, and what it decided here:

- An index in `AGENTS.md` beat a skill, which agents often [never opened](https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals). So `pushduck init` writes one, and the skill ends by asking for one.
- Agents [skip reference files](https://supabase.com/blog/supabase-agent-skills). So the skill is one short file.
- Naming the approach that fails [beat a tip](https://developer.microsoft.com/blog/what-is-agent-experience-ax/). So warnings are wrong/right pairs, beside the code they are about.
- Long context files [cost more and did not help](https://arxiv.org/abs/2602.11988). So the note in `AGENTS.md` is a pointer.
- Agents [reported success after errors](https://stripe.com/blog/can-ai-agents-build-real-stripe-integrations). So the skill says when not to.
