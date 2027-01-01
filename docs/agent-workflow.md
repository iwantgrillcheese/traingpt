# Agent workflow

This public document records only safe collaboration boundaries for the OpenCode
organization. Confidential operating procedures, provider details, ownership
ledgers, internal backlog, decisions and executive briefings live in the private
`iwantgrillcheese/traingpt-operations` repository and must never be copied to
public issues, files, logs or reports.

## Roles

Project-level V2 Markdown definitions live in `.opencode/agents/`:

| Agent ID | Mode | Responsibility |
| --- | --- | --- |
| `engineering-manager` | primary | Coordination, prioritization, delegation and founder reporting |
| `backend-engineer` | subagent | Training engine, APIs, persistence, integrations and performance |
| `frontend-engineer` | subagent | Web, mobile, accessibility and athlete UX |
| `qa-engineer` | subagent | Independent regression tests and synthetic validation |
| `code-reviewer` | subagent | Independent read-only correctness and security review |
| `research-scientist` | subagent | Cited endurance science and coaching methodology |
| `seo-manager` | subagent | Proposal-only organic acquisition and technical SEO |

The Engineering Manager delegates bounded work to the specialists. Specialists do
not delegate further. Research Scientist launches require founder approval and an
approved paid-use budget.

## Collaboration and safety boundaries

- Use GitHub issues and pull requests as the shared coordination record, but keep
  confidential operational content out of the public repository.
- Check current branches, worktrees, active sessions, issues and PRs before
  assigning work. Use isolated worktrees for concurrent implementation.
- Require independent QA and read-only code review for substantive changes.
  Reviewers report findings rather than editing the author's implementation.
- Do not modify application behavior under an administrative task. Never deploy,
  merge, publish, mutate production data or incur paid services without explicit
  founder approval.
- Never send secrets, credentials, personal data, raw athlete records or
  confidential repository material to an unapproved provider or public channel.
- Agents do not administer their own configuration or permissions. Configuration
  changes belong to a separately founder-authorized administrative task.
- Work stops when the assignment or approved operating window is complete. Do not
  start unrelated recurring work automatically.

## Private operations

The private `iwantgrillcheese/traingpt-operations` repository is the only
authorized destination for internal backlog, ownership and coordination records,
decision history, operating schedules and executive briefings. The public
application repository is never a fallback reporting destination.
