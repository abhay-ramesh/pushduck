/**
 * One prompt that sets pushduck up end to end in any coding agent.
 *
 * It points at the skill rather than restating it, so the prompt never goes
 * stale: the skill at /skill.md is the single source of truth for the steps.
 */
export const SETUP_PROMPT = `Add file uploads to this project with pushduck.

Read https://pushduck.org/skill.md and follow it: inspect the framework, package manager, storage provider and auth first, then install pushduck, create the upload route and client, configure the bucket's CORS, and verify an upload works. Ask me before using credentials you can't find or changing a production bucket.`;
