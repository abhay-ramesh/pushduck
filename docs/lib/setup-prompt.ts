/**
 * One prompt that sets pushduck up end to end in any coding agent.
 *
 * The steps, and when to stop and ask, are in the skill, so there is one place
 * to keep right. It stays on one line without quotes, `$` or backticks: the
 * homepage also puts it in a shell command.
 */
export const SETUP_PROMPT =
  "Add file uploads to this project with pushduck. Read https://pushduck.org/skill.md and follow it.";
