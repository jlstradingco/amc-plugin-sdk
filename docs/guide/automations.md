# Automations

An **automation** is a multi-step job Omniscio runs for you — a nightly digest, a
release checklist, a repo sweep. Where a plugin adds a *surface* to Omniscio (a
sidebar view, a backend, a webview), an automation is a *recipe*: an ordered list
of prompts Omniscio executes as agent sessions.

You publish both to the same marketplace, with two different tools:

| | Plugin | Automation |
|---|---|---|
| What it is | Code that extends Omniscio | A recipe Omniscio runs |
| Written in | TypeScript | JSON (`.recipe.json`) |
| Tool | `omniscio-plugin` | `omniscio-automation` |
| Ships as | A `.amcplugin` archive | The recipe definition itself |

Both binaries come from the same package, so if you already have the CLI you
already have this:

```bash
npm install -g @omniscio/plugin-cli
```

## Start one

```bash
omniscio-automation init "Daily Digest"
```

That writes `daily-digest.recipe.json` and a `README.md`. The scaffold is a
working two-step automation, not a stub — `init` followed by `validate` passes
with nothing to fix. Edit the `steps` array to make it yours.

For the full recipe format — control flow, parameters, run memory, scheduling,
approval gates — see Omniscio's own
[Recipe Authoring Guide](https://github.com/jlstradingco/Agent-Orchestrator/blob/master/docs/RECIPE_AUTHORING_GUIDE.md).
This page covers only what is specific to *publishing* one.

## Check it

```bash
omniscio-automation validate
```

Six groups of checks run locally:

- **Structure** — a name, at least one step, a known `executionMode`.
- **Steps** — every step has a name, and every prompt step carries a non-empty
  `prompt` (a `promptFile` also counts locally, though a file on disk cannot be
  shared). Approval, escalation, sub-recipe, pipeline-expansion, script and
  trigger_automation steps run without a prompt; approval and escalation steps
  instead need an `approvalGate` with a message. Every entry in a steps array is
  actually a step. Omniscio's own pre-flight blocks a run on an empty prompt, so a
  published automation with one can never actually run.
- **Portability** — nothing the person installing it will not have. See below.
- **Secrets** — anything key-shaped or a path pointing into your home directory,
  anywhere in what gets published.
- **Marketplace limits** — the hard caps a submission is refused for: at most 200
  steps, 256 KB of shareable definition, and a name that turns into a usable
  marketplace id. These fail here rather than as a bare `400` after an upload
  attempt is already spent.
- **Fields that will not be published** — informational only. An automation
  travels as an allow-listed envelope, at the top level and inside every step, so
  a field outside it is dropped rather than shipped. Usually a typo; occasionally
  a surprise worth knowing about before you go looking for it in the catalog.

Errors block a publish; warnings and notes do not. Exit code is `0` when clean or
advisory-only, `1` when anything errored — so it drops straight into CI. Add
`--json` for machine-readable findings.

To also get the marketplace's own verdict:

```bash
omniscio-automation validate --check --version 1.2.0
```

This asks the marketplace whether the exact submission you are about to make
would be accepted, so it catches the two things only the server can know: the
automation id already belonging to another developer, and that version already
being published. Pass the `--version` you actually intend to publish, or the
second answer is about a version you were never going to submit.

If that endpoint is unavailable, you get a note and the local result stands. It
never turns an unreachable server into a validation failure.

## Why some automations cannot be shared

An automation travels as *just its definition*. Anything that reaches outside
that definition will not exist on the machine that installs it, so `validate`
refuses it — with the fix:

| Blocker | Why | Fix |
|---|---|---|
| A **sub-recipe** step | Calls a recipe the importer does not have | Inline the steps, or publish the sub-recipe separately |
| A **script** step | Runs a file that only exists on your disk | Replace with a prompt step |
| An **unsupported step kind** | Only prompt, approval, escalation and pipeline-expansion steps travel | Use one of those kinds |
| A **prompt file** | Reads the prompt from disk instead of carrying it | Inline the prompt text |
| A **target project** | Pins the step to one of *your* projects | Remove `targetProjectId` |
| **Project scope** | The whole automation is tied to a local project | Set `"scope": "global"` |

These are checked in your `steps` **and** in every named array under
`pipelines`. Both are published, so both have to be portable — and the same goes
for the step checks: a prompt step inside a pipeline with an empty prompt is caught
too, because it would stop the automation just as surely as a top-level one.

::: tip Stricter than the server, on purpose
The marketplace only inspects your top-level `steps`, so a script step inside a
pipeline would be *accepted* by the server. `validate` refuses it anyway: it
still travels, and it still cannot run on the importer's machine, so accepting it
means shipping an automation that installs and then does nothing. If you have a
reason to publish one regardless, `publish --skip-validation` is the way past.
:::

The same is true of the advisory secret scan, which sweeps everything a publish
ships — every step prompt, exit message, approval-gate message and supervisor
prompt, plus parameter defaults, `onComplete` and `supervisors` — not just the
description. A pasted API key warns wherever it sits. It only ever warns: a
published automation is world-readable, so a false positive must never block you,
and only you can tell.

## What actually gets published

An automation travels as an **allow-list**, not as your file. Only the fields the
envelope defines are carried, at the top level and inside every step — so local
ids, project references and anything the envelope has never heard of stay on your
machine whether or not you remembered to remove them.

That is a safety property, but a silent one, so `validate` names what it dropped:

```
ℹ Inside your steps, "workingDir" will not be published.
  → Remove the field, or check the spelling if you meant a step field that does travel.
```

Informational only — it never blocks a publish. Fields Omniscio itself always strips
(`id`, `createdAt`, `scope` and friends) stay quiet, because every recipe exported
from Omniscio carries them and an advisory that always fires is one nobody reads.

## Publish it

```bash
omniscio-automation publish --changelog "what changed in this version"
```

The first publish opens your browser for GitHub sign-in and stores a token at
`~/.amc/marketplace-token`. Later publishes reuse it and renew it silently.

Then it asks you to confirm the account, defaulting to **no**:

```
Publishing as: octocat
? Publish this automation to the marketplace as "octocat"? › (y/N)
```

That question is not ceremony. GitHub sign-in silently reuses whatever account
your browser is already logged into, and a published automation carries that
name permanently. If it is the wrong one, answer `n` and re-run with
`--switch-account`.

Useful flags:

- `--dry-run` — do everything except the upload. Good for CI.
- `--version <v>` and `--category <c>` — the version is three numbers separated by
  dots (`1.0.0`, never `v1.0.0` or `1.0`), and the six categories are `planning`,
  `development`, `testing`, `devops`, `productivity`, `other`. Both are checked
  before anything is uploaded, so a typo costs you nothing.
- `--as <github-user>` — abort unless that account is the one signed in. Worth
  using in CI so a stray token cannot publish under the wrong name.
- `-y` / `--yes` — skip the confirmation question. For CI, where nobody is there
  to answer it; pair it with `--as`.
- `--switch-account` — sign out and re-authenticate as someone else. Shared with
  `omniscio-plugin`, so this switches the account for both tools.
- `--skip-validation` — publish despite local errors. Rarely what you want. It
  never skips the account confirmation.

Publishing creates a **submission**, not a listing. A human reviews it:

```bash
omniscio-automation status
```

## What the person installing it sees

An installed automation arrives **paused**. They review its steps and approve it
in their inbox before it can run even once. That is deliberate: an automation is
executable, so it never runs on someone else's machine without their explicit
say-so.

Write your prompts as if a stranger will read them before deciding whether to
trust them — because that is exactly what happens.
