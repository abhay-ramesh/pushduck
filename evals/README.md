# Agent evals

Gives a coding agent a small Next.js app and a task, then checks what it built by running it.

```bash
bun evals/agents/run.ts library              # add uploads with pushduck
bun evals/agents/run.ts avatar               # the same, with the details left to the agent
bun evals/agents/run.ts cli --model haiku    # set up through the CLI only
bun evals/agents/run.ts library --runs 5     # five samples, four at a time
bun evals/agents/run.ts choice               # pushduck is not named: does it get chosen, and why not?
bun evals/agents/run.ts avatar --runs 4 --baseline  # the same task without our docs, beside it
bun evals/agents/run.ts --check library DIR  # check a finished app again
```

It prints each check, then the turns, time and cost, the tool calls that failed, and where the agent looked pushduck up (the skill, the docs in the package, the website). A transcript is saved beside each app, for finding out why. The agent installs this checkout's packages from a registry on your machine, so a change can be tried before it is released. It reads pushduck.org as it is deployed.

Run it by hand before and after changing docs, errors, the CLI or the skill. It starts `claude` with your account and costs money (`--budget`, in dollars, defaults to 3), so it is not part of CI. The agent can run any command except `pkill` and `killall` without asking, as you: use a machine where that is fine. One run is one sample: compare `--runs 5` on the two versions before concluding anything, and give the sample size with the result.

The checks ask the running app for upload URLs and look at the answers, never at the code, so any solution that works passes. To add a task, write `agents/tasks/<name>.md` and its checks in `BEHAVIOUR` in `run.ts`.

`--baseline` runs the task a second time with a package that has no docs and no skill, only code and types. That is the only way to tell help from drag: a page that agents read and that changes nothing still costs every one of them its tokens. Compare the checks and the cost, together. The result holds for the setup it prints (agent version, model, system, commit), so run it again when one of those changes.

The first such comparison found no help: on `avatar`, Haiku passed every check in 3 of 3 runs with our docs and 4 of 4 without, at the same median cost ($0.04). It got by on the README and the types. (A fourth run with docs installed the published version and does not count. Claude Code 2.1.358, macOS, 28 December 2026.) So that task cannot justify more docs for agents. One that needs what the README leaves out could.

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
- An unpinned scaffolder [built on a version from 2020](https://developer.microsoft.com/blog/what-is-agent-experience-ax/), and the agent took it as a success. So every command we print or document has `@latest`, and `check:docs` fails without it.
- A JSON input mode [cost 4 to 11 times more, and Haiku then failed 3 of 5 runs](https://developer.microsoft.com/blog/what-is-agent-experience-ax/). So the CLI takes flags, and only its output can be JSON.
- Agents want [one command that says whether all of it worked](https://lucumr.pocoo.org/2026/2/9/a-language-for-agents/). So `pushduck test` checks the key and CORS, and exits 0 only when an upload would work.
- Agents read code with grep, and [aliases and re-exports mislead them](https://lucumr.pocoo.org/2026/2/9/a-language-for-agents/). So a type is declared under the name people import, and a test keeps it that way.
