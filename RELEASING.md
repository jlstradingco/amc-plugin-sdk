# Releasing the SDK

How `@omniscio/plugin-sdk`, `@omniscio/plugin-cli` and `@omniscio/plugin-dev-shell` reach npm.
The three are **released together** on one version number.

The packages live in **`plugin-sdk/` inside the Omniscio repository**. That folder is the source
of truth; `github.com/jlstradingco/amc-plugin-sdk` is a read-only mirror the app syncs from it,
and nothing is ever committed there by hand.

**A compatible release is a version bump whose comparator report against npm has zero `major` and
zero `hold` findings; a breaking release also needs a verified release decision and a public migration record.** The mirror
sync is the existing, live mechanism that picks the committed folder up and carries it, with the
generated kit reference and verified host evidence, to the public read-only repository. The
automatic compatible release preparation (`releasePrep`) ships OFF, so nothing auto-releases
today. The mirror's `publish.yml` workflow publishes every version npm does not have yet when a
fresh first-attempt push run on `master` touches package versions, release decisions,
mirror-delivered host evidence or retry records. Manual rehearsals (`workflow_dispatch`) are
read-only dry runs with no publish path and no publishing authority; reruns have neither.
Only a fresh first-attempt push run on `master` can publish or establish a failure. Nobody holds
an npm key: npm trusts that one workflow in that one repository (npm "trusted publishing"), and
every version it publishes carries a public provenance record of the commit and run that built it.
Before anything is published, a comparator checks the packed candidate against what is already on
npm; executed consumer-rehearsal evidence can lower a finding only when its candidate integrity
matches exactly, and a breaking or held release still needs a verified release decision file. The
3.8.0 release follows the compatible path: it needs no decision file and holds its incompatible
additions for 4.0.0.

## The folder stands alone

The mirror is this folder and nothing else, so nothing in it may reach outside it.

- **Every build, test and script works with no Omniscio repository around it.** The host test
  `tests/unit/plugins/sdk-folder-stands-alone.test.ts` (in the Omniscio repository) fails on any
  path in this folder that resolves outside it — in package scripts, string paths, and
  `path.join` / `path.resolve` / `new URL` calls, however they are wrapped.
- **`scripts/run-work-entry.mjs` runs package entries.** Inside the Omniscio repository it hands
  the call to the repository's own work runner, so the repository's admission rules still apply;
  in the mirror there is no such runner and it runs the entry directly. If it finds the Omniscio
  repository but not its runner, it refuses rather than run the entry unadmitted.
- **A comparison against the app belongs in the app's tests**, not here — for example
  `tests/unit/plugins/sdk-namespace-members.test.ts` checks the published bridge and context types
  against the app's own surface.
- **The docs site is built by the Omniscio repository**, which publishes it at
  [docs.omniscio.com/sdk](https://docs.omniscio.com/sdk/). The folder's `build` script builds only
  `packages/*`, and the mirror has no docs workflow.

## `packages/sdk/src/generated/` is not in git, and a build needs it

The SDK's generated reference (the permission list, the manifest schema, the icon names, the host's
context types) is produced, never hand-written:

```sh
npm run scripts:run -- plugin-kit:generate   # from the Omniscio repository root
```

In the Omniscio repository every file it writes is listed in the root `.gitignore`, so a fresh
clone carries none of them — and `packages/sdk/src` imports from that folder, so `pnpm build` there
fails until the generator has run. Run it once after cloning, and again whenever a host surface
changes. In the mirror there is nothing to do: the mirror sync runs the generator itself and commits
its output with the folder (`scripts/ops/plugin-sdk-mirror.mjs`), and release-prep packaging writes
fresh generated files into its extracted candidate before install and build, so a clean source
clone with no generated files still packs the candidate. Only `sdk-facts.ts` is compiled into the
packed SDK's `dist/generated/` and shipped in the npm tarball; `manifest.schema.json`,
`permissions.json`, `icon-names.json` and `sdk-types.d.ts` remain mirror-source files. A host
change that only alters a non-shipped generated JSON file is not a published SDK change, and prep
still reports `no-change` when the packed bytes are identical.

## What the mirror's workflows run

GitHub reads workflows only at a repository's root, so the three files in `.github/workflows/` run
**in the mirror**, where this folder is the root.

- **`ci.yml`** — on every push, pull request and manual start: install, `pnpm build`,
  `pnpm run typecheck`, `pnpm run typecheck:examples`, `pnpm --workspace-concurrency=1 -r test`.
  - `pnpm install` keeps `--ignore-scripts`: it skips electron's binary download, a dev-shell
    dependency that no build or test launches.
  - pnpm is pinned to the major that `package.json`'s `packageManager` names, so a new pnpm major
    never arrives unannounced.
  - `pnpm build` is not the whole typecheck: the build configs exclude `src/__tests__` so the
    packages do not ship their own specs, and only `pnpm run typecheck` checks those.
  - The examples are not workspace members (each pins a published range so an author can copy one
    out), so `typecheck:examples` checks them against the freshly built local `dist/`.
  - Tests run one package at a time so the CLI's real-`tsc` end-to-end test is not starved.
- **`release-readiness.yml`** — on pushes and pull requests to `master` that touch packages
  (including generated files under `packages/sdk/src/generated/`), either release script, the root
  manifests/lockfile/workspace config, `.npmrc`, tsconfigs, `vitest.config.ts` or the workflow
  itself, and on a manual start; docs-only and changelog-only changes do not trigger it. It installs
  with `--frozen-lockfile --ignore-scripts`, builds, and runs
  `node scripts/check-release-readiness.mjs`. It is strictly read-only: `permissions: contents:
  read`, with no `id-token`, no secrets, no `registry-url` and no `npm publish` (not even
  `--dry-run`). It packs and workspace-checks every package, skips published versions by number for
  publishing, fetches the npm-published tarball for each version npm already has, and compares
  shipped file contents with archive metadata and entry order ignored. A missing version or
  changed content at an unchanged version (generated-only changes included) is reported as
  `RELEASE NEEDED` in the GitHub Actions summary and as a warning annotation; the job exits 0 for
  that report. An npm lookup, tarball download or archive parse that fails exits non-zero and never
  reads as "no release needed". The full build, typecheck, examples and test checks remain
  `ci.yml`'s job on every push and pull request; this workflow adds only the build needed to pack
  plus the drift check.
- **`publish.yml`** - runs on pushes to `master` that touch `packages/*/package.json`,
  `release-decisions/**`, `host-release-evidence/**` or `release-retries/**`, and on a manual start
  (`workflow_dispatch`) with no inputs. It has three jobs: a read-only **verify** job, a read-only
  **rehearse** job for manual starts and a **publish-only** job.
  - The verify job has `permissions: contents: read` and no identity token. It installs,
    builds, typechecks and tests every package, packs the three packages once, writes and checks
    the artifact digest manifest with `scripts/verify-packed-artifacts.mjs`, and uploads the packed
    tarballs plus `artifact-digests.json`. It cannot publish anything.
  - The publish-only job needs verify to pass and runs only for a fresh push to the default branch
    (`github.event_name == 'push'`, `refs/heads/<default>`, `github.run_attempt == 1` and a
    successful `needs.verify.result`). A manual dispatch with any inputs, a non-master push, a tag
    push, a pull request, a failed verification or a workflow re-run cannot enter it. Manual
    rehearsals (`workflow_dispatch`) and reruns have no publishing authority and can never
    establish a failure; only a fresh first-attempt push run on `master` can publish or establish a
    failure. Every guard stays in the publish path: the comparator with consumer evidence and the
    version decision, the host-first provenance check, the stale-ref refusal and the byte-matched
    resume. It is the only
    job that holds `id-token: write`; its only credential is the short-lived token GitHub issues to
    that run, in the `npm-publish` environment, and it pins the npm CLI to 11.21.0 for OIDC
    trusted publishing. It refuses a stale ref (when the branch tip moved past the commit being
    built), downloads the verified artifacts, re-checks the digest manifest, runs
    `scripts/publish-unreleased.mjs --check-host-first --sdk-version <version>`, and then runs
    `scripts/publish-unreleased.mjs --from-artifacts packed-artifacts --decision
    release-decisions/<version>.json` (the flag is always passed; a missing decision file is
    refused for `major`/`hold` and tolerated for a compatible change). It preflights all three
    packages first, then publishes each missing version npm lacks directly under the intended tag
    `latest` in dependency order and waits for the registry to show matching bytes after each
    publish. **Staging-tag promotion was removed:** npm's OIDC identity does not grant `npm
    dist-tag` rights, so the job never runs a dist-tag command; `latest` moves with each package's
    direct publish (non-atomic across the three packages, and a fresh push converges). Two runs
    never publish at once.
  - A `major` release also carries its public migration record at
    `release-migrations/<version>.json`; the publish gate checks the decision and the record
    together and refuses a same-major `major` or an uncovered finding.
  - A **manual start is rehearsal only**: the rehearse job runs after verify with read-only
    permissions, no `id-token`, no `registry-url` and no secrets. It downloads the verified packed
    artifacts, re-checks their digests, runs the host-first check and runs
    `publish-unreleased.mjs --from-artifacts packed-artifacts --decision
    release-decisions/<version>.json --dry-run`. It has no publish path, never enters the publish
    job, never publishes and never moves a dist-tag, and has no authority to establish a failure.
    The same goes for reruns; only a fresh first-attempt push run on `master` can publish or
    establish a failure.
- **`host-first-check.yml`** - a manual, read-only workflow (`permissions: contents: read`) that
  runs `node scripts/publish-unreleased.mjs --check-host-first` (optionally with `--sdk-version`)
  against the mirror's delivered `host-release-evidence/` directory. It reports whether a released
  host artifact's packaged SDK facts carry a contract version at least the target SDK version.
  The evidence is not committed by hand: the mirror's ops job derives
  `host-release-evidence/<hostVersion>.json` from each published host release that carries the
  `host-sdk-facts.json` release asset, and delivers it to the mirror with a fresh commit. The
  producer verifies the release metadata (not a draft; prerelease state matches stable or
  experimental), the feed and facts asset sha256 digests, the feed version/artifact/sha512, the
  packaged `AMC_PLUGIN_SDK_VERSION` facts, and the source tag commit (`Release-Built-Sha` and
  parent for stable; the tag commit itself for experimental). Hand-inserted evidence in the source
  folder is ignored; the publisher re-verifies the cited release metadata, asset digests and
  packaged facts before trusting an evidence file. Older releases without `host-sdk-facts.json`
  produce no evidence, so 3.8.0 is refused until a verified published STABLE Omniscio host release
  carrying the packaged SDK facts asset with `AMC_PLUGIN_SDK_VERSION >= 3.8.0` ships and the
  mirror delivers its evidence automatically. Eligibility is stable-only: a stable SDK needs a
  verified published STABLE host carrying SDK >= the target, whatever its SDK major; experimental
  hosts never qualify and a host below the target (including every 3.x host for a 4.0.0 target)
  does not. The newest qualifying stable host is picked by app semantic version, every
  evidence file is validated independently with unrelated invalid files isolated and reported, and
  conflicting duplicate provenance, a rollback (a newer stable app carrying a lower SDK than an
  older stable app) or no valid qualifying host fails closed with a named reason. The
  same shared owner runs inside the publish-only job, the recovery guard and the read-only CLI
  before any publish or retry write; `--host-evidence <dir>` points it at another evidence
  directory.

The packaged facts asset is produced by the app packaging pipeline: `appPackageJson` writes
`pluginSdkVersion` into the packaged `out/main/package.json`, the Windows `afterAllArtifactBuild`
hook reads that manifest from the built `app.asar`, combines it with the release source commit
and version, and writes `dist/host-sdk-facts.json`; both release workflows upload it as a release
asset. When a host release is published, the mirror ops job sees the release, derives the
evidence file and pushes the mirror, which triggers `publish.yml` on `host-release-evidence/**`
with no manifest edit and with release-prep off.
  - The mirror sync itself is the existing, live mechanism. The release-prep automation
    (`scripts/ops/plugin-sdk-release-prep.mjs`, run from the mirror's cadence) ships OFF
    (`releasePrep` stays `false`) and does nothing unless explicitly enabled. Turning it on is a
    separate change made after the 3.8.0 release is verified on npm.
    Its `packCandidate` dep installs and builds the committed folder before packing, matching
    `publish.yml`'s verify job. A compatible candidate (`none`, `patch` or `minor`) gets a
    deterministic version-only patch that changes only the three package `package.json` `version`
    fields. The generated `plugin-sdk/packages/sdk/src/generated/sdk-facts.ts` is never tracked or
    patched: the kit generator reads the SDK version from `plugin-sdk/packages/sdk/package.json`
    (its one owner) and emits `AMC_PLUGIN_SDK_VERSION` into the untracked generated file at mirror
    and build time; prep writes that patch under its state directory and submits it through this repository's normal
    `scripts/finish.mjs` patch road (`--patch`, deterministic `--slug`, `--base`, `--roadmap`,
    `--test`, `--tools` and the change-summary flags). It never commits directly to `master`,
    publishes, tags or activates anything. A repeat run for the same candidate key returns
    `already-submitted` with no new prepare or finish spawn; a changed candidate key creates a new
    submission and records `supersededRef` on it and `supersededBy` on the prior record; a pending
    patch whose base is no longer `master` is refused as `stale-candidate`. Submissions are bounded
    to `RELEASE_PREP_MAX_SUBMIT_ATTEMPTS` = 3 attempts and then record `submission-failed`. A
    confirmed `major` break raises one notice per distinct break and submits nothing; a `hold` is
    recorded as `held-for-investigation` with its `holdKey` and sorted `findingIds` and submits
    nothing; compatible findings never send a notice. Missing `pnpm`, `npm`, `tar` or an unavailable
    registry/network is recorded as `tools-missing`. In all cases prep reconciles remote and
    registry drift in its own state only.

## The release comparator and the decision file

Two small modules under `scripts/` decide whether a candidate is safe to publish under the version
number it carries. Both are plain Node (18 or newer), fetch nothing, and add no dependencies.

- **`scripts/compare-release-surface.mjs`** compares two packed sets: the **baseline** (what npm
  already publishes) and the **candidate** (what this folder packs to). A packed set is one
  tarball per package. Array order, archive metadata and gzip headers are ignored, and the
  comparison reduces each tarball to a digest over its sorted files, so only real content counts.
  It reports **findings**, each with a stable id, package, kind, path, detail, severity and whether
  it needs compatibility evidence. The kinds are export added, export removed, type changed,
  permission added, permission removed, union widened, union narrowed, dependency changed,
  manifest rule changed, CLI contract changed, runtime contract changed, and unknown change.
  Severity is one of `none`, `patch`, `minor`, `major` or `hold`.
  - Ignored as noise: each `package.json` version field, internal `workspace` ranges between the
    three packages that match the candidate version, the generated version literal in
    `sdk-facts`, README, CHANGELOG, other `*.md` and LICENSE files, source maps, archive metadata
    and file order. A change only in those files is not a finding.
  - **Host gates are compared too.** The per-method host requirements use schema
    `omniscio.plugin-host-gates/1`, `sdkVersion`, and a `methods` array of
    `{ method, permissions, gate }` entries generated by
    `scripts/plugin-kit/generate-host-gates.mjs`. Exact, version-bound, immutable history is kept
    separately from derived current data:
    - Tracked host-gates history is `plugin-sdk/release-data/host-gates/<version>.json`:
      `3.5.0.json` is the released 3.5.0 history; `3.8.0.json` and `3.8.1.json` belong to versions
      that were passed over, stay as they are and are never used for another version; `4.0.0.json`
      is a draft for a version npm does not list yet. A released version's history file is recorded
      once from the pinned source commit and is never rewritten or regenerated at land time. The
      release's stale tracked draft is replaced only by a fresh file generated from the exact
      commit that carries its decision and migration record, never relabelled or reused. No
      history file has a generated-file exemption.
    - Current candidate gates are **derived** at mirror/prep time from the pinned source commit
      with `buildCurrentHostGatesAtCommit`, never from the working tree. When the capability source
      imports `src/shared/unreleased-features-gates.generated.ts`, that table is rendered from the
      pinned commit's `src/shared/unreleased-features/` entries with the repo renderer, never
      substituted with an empty table. The mirror delivers them
      as `plugin-sdk/release-data/host-gates/current.json` alongside the tracked baseline history;
      `current.json` is never tracked in the source tree. Gate kinds are derived restriction-first:
      `firstParty`, then `ownerPlugin`, then `none`, then `permission`; the immutable 3.5.0 baseline
      branch keeps the legacy none-first mapping so `3.5.0.json` regenerates byte-identically, and
      any newly recorded history uses restriction-first.
    - Prep and publish both require the baseline history for the published baseline version and the
      current derived data for the candidate version. Missing, malformed or wrong-version gate data
      is a named `hold` before any submission or publish call; current data is never substituted
      for history and no early return skips comparison.
    - `compareReleaseSurface({ baseline, candidate, baselineGates, candidateGates })` validates
      both documents and binds their digests into the report digest. A gate-only change changes
      the prep candidate key, dedupe keys and mirror content detection, so it is re-judged even
      when every package byte is unchanged. A **changed requirement on an existing method** is
      `major` with `needsEvidence: true`: for example current gates that add `auth.session` to
      `bridge.auth.getWebAuth` report `permission-added` at
      `host-gates#bridge.auth.getWebAuth` with detail `method bridge.auth.getWebAuth now requires
      auth.session`. A requirement removed from a method, or a relaxed gate, is `patch`. A method
      reserved to first-party or owner plugins, or released from that reservation, is reported even
      when its permissions change in the same release. A method in the baseline table and missing
      from the candidate table is `major` `export-removed`.
  - **The rest of each package is compared too.** In `package.json`, a changed `type`, `engines`,
    `os`, `cpu` or `sideEffects` is `major` (removing one of the last four is `minor`). An added or
    changed `preinstall`, `install` or `postinstall` script, and an added optional dependency, are
    `hold`; a removed install script is `major`. A changed `sdk-facts` constant that the
    declarations do not already report is `major`. A command file is judged by its CLI contract
    alone only when nothing else in it changed.
  - **Who writes a type decides which way a change breaks.** A type is plugin-written when it is
    the manifest or the backend, or is reachable from a parameter of a host method (test helpers
    excluded); a required member added to it is `major`. A function the plugin writes (a callback)
    is judged the other way round from a host method: a widened parameter is breaking, a narrowed
    or added one is compatible, and a widened return is compatible. Parameters are matched by
    position, so a rename is `patch`.
  - Additions are `minor`. Compatible fixes are `patch`. Changed signature parameters that only
    widen what callers may pass, and members the host provides (added by the host rather than
    required from the plugin), are `minor`. Removing or changing a private helper that is not
    reachable from the public declarations is `patch` with detail `private helper`, not a break.
    The permission-partner rules (`PERMISSION_PARTNER_RULES`) are unenforced partner data: an
    added or removed rule is `patch` with detail `unenforced partner data`, never `major`.
    Generated `sdk-facts` constant tuples are compared strictly as JSON string arrays. A pure
    end-append is `minor` `union-widened` only when the package is `@omniscio/plugin-sdk`, the
    original declaration is in `dist/generated/sdk-facts.d.ts`, the name is on this allow-list and
    every existing entry stays unchanged at its position: `SHARE_HOSTING_ORIGINS` (host-origin
    allowlist whose primary origin stays first), `PLUGIN_CATEGORIES` (closed catalog category list),
    `SIDEBAR_GROUP_IDS` (closed sidebar group list), `WIDGET_SHAPES`, `RICH_WIDGET_SHAPES`,
    `SIDEBAR_WIDGET_KINDS` and `WIDGET_FACE_NAMES` (closed widget shape/kind lists), and
    `WIDGET_TONES`, `WIDGET_ICON_NAMES`, `WIDGET_ACTION_IDS` and `SIDEBAR_TAG_COLORS` (closed
    choice/palette lists). A same-named tuple declared in another SDK file or another package is
    `major`. A re-export (for example from `dist/index.d.ts`) resolves to its original declaration
    and is judged and reported once at that declaration, never at the re-exporting file and never
    twice. Removals, reorders, duplicate changes, non-string elements, parse failures, non-listed
    tuples (including `PROCESS_INTERPRETER_DENYLIST`, a security restriction) and every other
    changed tuple are `major`; removing `PLUGIN_PERMISSIONS`, `MANIFEST_VALUE_BOUNDS` or
    `PERMISSION_PARTNER_RULES` still reports a `major` removed export while their changed values
    keep their dedicated findings without duplicates.
    Removing a public export, in any entry or format, is always `major` and is never lowerable by
    consumer evidence. Removals of other public surface, narrowing, tightened host gates,
    dependency major moves, behavioural changes without evidence, and anything the classifier
    cannot classify or read (detail `needs investigation`) are `major` or `hold`. A `hold` is not
    a confirmed break: it is held for planner investigation (`held-for-investigation`) and raises
    no notice.
  - The CLI is `node scripts/compare-release-surface.mjs --baseline <dir> --candidate <dir>
    [--evidence <file>] [--decision <file>] [--migration <file>] [--json]`. It exits 0 for
    `none`/`patch`/`minor`, 3 for `major`, 4 for `hold`, and 1 on error. With `--decision`, a
    `major` report is accepted (exit 0, report unchanged) only for an intended major whose verified
    decision and covering migration record pass the gate below; `--migration` defaults to
    `release-migrations/<version>.json`. An invalid or unreadable decision file exits 1 before any
    report is printed; a valid decision that does not qualify keeps exit 3 or 4 and prints the report.
  - `nextVersion(baselineVersion, report)` turns the baseline version and the report into the next
    semver version, or `null` for `hold`.
- **Consumer evidence can lower a `major` finding only by executed tests.** The harness in
  `plugin-sdk/packages/sdk/src/__tests__/host/sdk-release-rehearsal.test.ts` builds and runs 3.5.0-era consumers against the
  packed candidate tarballs (a packed-tarball directory passed in `SDK_PACKED_DIR`, or the workspace
  packed into a temp directory when it is unset) and writes
  `omniscio.sdk-consumer-results/1` to `SDK_CONSUMER_EVIDENCE_OUT` when set. Each case lists only
  the round-5 finding ids it truly exercises. `plugin-sdk/scripts/record-consumer-evidence.mjs
  --results <file> [--results <file> ...] --candidate <packed dir> --out <file>` turns passing cases
  from one or more results files (the rehearsal and host-gate specs included) into
  `plugin-sdk/release-data/consumer-evidence/<version>.json` (`omniscio.sdk-consumer-evidence/1`)
  with the candidate package integrities and an `evidenceDigest` over canonical JSON. The
  comparator accepts `--evidence <file>` (or `{ evidence }`) and lowers a finding to `minor` only
  when the record names its id, its schema and classifier version match, its digest verifies and
  its candidate integrity set equals the compared candidate exactly. The tracked
  `consumer-evidence/3.8.0.json` file is immutable historical executed evidence: it is never
  rebuilt at land time and its records are never hand-edited. If candidate package bytes change
  before release, re-run the consumer rehearsal against the new packed tarballs and record the
  new candidate integrities/digest with `record-consumer-evidence.mjs` rather than editing
  records by hand. Only a behavioural finding
  marked `needsEvidence` can be lowered; removed public exports (`export-removed`) are never
  lowerable. Lowered findings
  stay in the report with `evidence: { spec, case }`. A forged digest, stale integrity, wrong id,
  missing record or missing file lowers nothing, and a `hold` finding is never lowered. Evidence
  binds the candidate package integrities (name, version, integrity), each finding id and the
  canonical `evidenceDigest`; its schema and classifier version must match. It proves only the
  cases that ran and passed against the exact candidate: it cannot prove untested behaviour,
  cannot lower a `hold`, and cannot lower a removed public export. Evidence never whitelists a
  break, and a removed export is never lowerable. Never hand-write an evidence file; integration
  generates the real 3.8.0 file from the combined pack.
  The consumer-rehearsal spec itself also asserts that `buildConsumerEvidenceFromPack` reproduces the sorted passing-case finding records from the executed results and repeats with the same digest, and its fixture type consumers check the packed SDK's `mirrorComputers` and `brands.create` shapes against the host contract with positive and negative type cases.
- **`scripts/release-decision.mjs`** writes and verifies the decision record. A decision file lives
  at **`plugin-sdk/release-decisions/<version>.json`**. It binds all of these together:
  - the classifier version and the target version;
  - the baseline and candidate package lists, each entry a package name, version and
    `canonicalPackageDigest` (a sha256 over the sorted path-plus-content hash file map of the
    tarball);
  - `toolDigest`, a sha256 over the comparator and decision modules (their paths or bytes, consistently);
  - the migration id and digest (why a breaking or held change was accepted), the report digest,
    the sorted finding ids, and the approving role (`approvedBy`);
  - `decisionDigest`, a sha256 over the canonical JSON of the record without `decisionDigest`, so
    a decision can never refer to itself.

  `verifyDecision` re-checks every binding. It refuses a wrong schema, a digest mismatch, a
  different classifier version, a baseline or candidate integrity mismatch (a changed tarball), a
  different finding set, a target version that disagrees with or is lower than a baseline version,
  and a tool digest mismatch. A decision is replayable: anyone holding the same tool bytes, the
  same published tarballs and the same candidate can recompute and verify it.

  **A decision file is public-safe by construction.** It contains only digests, version numbers,
  finding ids, a migration id and an approving role string. It holds no private rationale and no
  person's name, so it can travel to the public mirror and still be re-checked there. The public
  per-finding reasons and the consumer migration notes live in the migration record below.

- **The major-release migration record** lives at **`plugin-sdk/release-migrations/<version>.json`**
  (`omniscio.sdk-release-migration/1`). It is tracked beside `release-decisions/`, travels with
  the folder to the public mirror, and carries:
  - `schema`, `targetVersion`, `migrationId` and `notes` (public upgrade notes for plugin authors);
  - `findings`, one entry `{ findingId, reason, migration }` per report finding of severity
    `major` (non-empty public strings: why it breaks and what a plugin author does about it).

  Its digest is `sha256Hex(canonicalJson(record))`; the decision's `migrationDigest` must equal that
  digest and `decision.migrationId` must equal `record.migrationId`. `parseMigrationRecord` reads
  and validates the record. The record's sorted finding ids must equal the report's `major`
  finding ids exactly: a missing finding, an extra or unknown id, or a duplicate is refused.

- **The intended-major publish gate** is one owner (`verifyMajorAcceptance` in
  `release-decision.mjs`) shared by the comparator and both publish paths. A refused report is
  publishable only when all hold: the required bump and report severity are `major` (any `hold`,
  unknown or evidence-invalid finding stays refused); the candidate target version's major is
  strictly above every baseline package version's major (a major inside the baseline major line
  stays refused even with a decision and migration record); the decision verifies against the
  exact report, target version and tool digest; and the migration record matches the decision and
  covers exactly the report's `major` finding ids. A compatible report keeps its existing path.
  `publishUnreleased` and `publishVerified` both read the migration record from
  `release-migrations/<version>.json` by default or an explicit `migrationPath`. Nothing creates a
  migration record or decision automatically: the planner writes and approves both.

  **No worker or automation creates a decision file.** It is written only after the planner
  approves the migration for that release, and only for the exact inputs (tool bytes, baseline
  tarballs, candidate tarballs) it was built from. If any of them changes, the old decision no
  longer verifies and a new one must be approved.

## How a version is published

The verify job packs the three packages once. pnpm rewrites the `workspace:^` ranges to real
versions; `scripts/verify-packed-artifacts.mjs` refuses a tarball whose `package.json` still
carries one, refuses a version mismatch with the source manifest, and writes
`artifact-digests.json` (a sha512 per tarball plus an unlisted-tarball check). The publish-only job
re-checks that manifest against the exact bytes it downloads, then
`scripts/publish-unreleased.mjs` (`publishVerified` in the module) does the rest in dependency
order - the SDK, then the dev shell, then the CLI:

1. **Preflight every package first, publishing nothing on failure.** It reads the registry version
   list through an injected registry reader: a package with any newer version than the candidate
   is refused, a target version already on npm must match the artifact's canonical digest or the
   run is refused as an ambiguous publish, and the baseline (the highest published version below
   the target) is fetched from npm. It loads `plugin-sdk/release-data/consumer-evidence/<version>.json`
   when present and compares the exact candidate artifact bytes with that baseline via
   `compare-release-surface.mjs`, then verifies the release decision via
   `verifyDecision` when the comparator requires one (a `major` or `hold` bump) or a decision file
   exists. A compatible change (`none`, `patch` or `minor`) needs no decision file and reaches the
   dry-run publish path without one. Any failure here throws `PublishRefusedError` and nothing is
   published.
2. **Publish directly under `latest`.** `npm publish <tarball> --access public --tag latest`
   publishes each missing version through trusted publishing. There is no staging tag and no
   promotion step: npm's OIDC identity does not grant `npm dist-tag`, so the script never runs a
   dist-tag command. Because each package moves its own `latest` as it publishes, the three-package
   release is non-atomic; if a later package fails, `latest` points at the new version on the
   packages already published and the old version on the rest until a fresh first-attempt push
   run on `master` finishes.
3. **Wait for the registry with bounded attempts.** After each publish the script polls the
   registry for the new version and checks its bytes match the packed artifact, with a bounded
   number of attempts and a fixed delay between them.

The CLI is `node scripts/publish-unreleased.mjs --from-artifacts <dir> --decision <file>
[--dry-run]`; the old no-flag behaviour (packing from the three package folders) is unchanged for
compatible cases. A **dry run** packs and checks every package, runs the same preflight (with no
decision required for a compatible change) and rehearses with `npm publish --tag latest
--dry-run`, and neither publishes nor moves a dist-tag.

A version npm already has with matching bytes is skipped, so a fresh commit pushed to `master`
(or a confirmed-failure retry record) after a partial failure publishes only what is missing and
converges `latest` as each remaining package publishes.
**Registry lag is normal:** npm's read API can answer `E404` or show an older `latest` for a short
time after a real publish; the bounded wait in step 3 is what handles it. An npm lookup that fails
for any reason other than "not found" stops the run rather than being read as "already published".
Do not conclude a publish failed from one lagging read and never publish a second time to "fix"
it. **Never `npm publish` a package
folder by hand**: npm ships `workspace:^` literally and every consumer's install breaks.

## The compatible 3.8.0 path and its three stages

The 3.8.0 path was prepared as a compatible minor release over the published 3.5.0, but 3.8.0 and
3.8.1 were never published; the first artifact to publish after 3.5.0 is 4.0.0, a major release. A compatible
release still needs the comparator against the real npm baseline to report zero `major` and zero
`hold` findings, and old consumers must still compile and behave. A compatible release needs no
`plugin-sdk/release-decisions/<version>.json`;
that file remains only for a `major` or `hold` release that the planner approves. A break whose
old behaviour cannot be supported safely stays isolated, remains a named `major` blocker and is
not lowered by evidence. Incompatible additions are deferred to 4.0.0 rather than shipped in a
compatible 3.8.0. The release runs in three ordered stages:

1. **Host-first.** The SDK package version is the host's plugin-SDK contract
   (`AMC_PLUGIN_SDK_VERSION`, generated into `packages/sdk/src/generated/sdk-facts.ts` from
   `packages/sdk/package.json`). The host refuses a plugin whose manifest `sdkVersion` exceeds that
   contract (`satisfiesRange` treats a bare version as a minimum, and the relabel rule covers
   majors 1 and 2 on a 3.x host and majors 1, 2 and 3 on a 4.x host), and the 3.8.0 CLI scaffolds
   `sdkVersion: "3.8.0"`. Host releases carrying contract 3.6.0 (`v0.1.139`) and 3.7.1
   (`v0.1.140-exp.6`) refuse a 3.8.0-scaffolded plugin (`plugins.incompatible.sdkVersion`); the
   optional author-set `plugin.minAppVersion` is a separate app-version floor and does not change
   this. A stable SDK needs a verified published STABLE Omniscio host carrying SDK contract >= the
   target, whatever its SDK major; experimental hosts never qualify. The newest qualifying stable
   host is picked by semver, each evidence file is validated with invalid files isolated and
   reported, and the check fails closed on conflicting provenance, rollback or no valid qualifying
   host. Ship such a host release first; a 3.8.0 host accepts old ranges (`^3.5.0`, `^3.6.0`, bare
   floors and relabeled majors), and a 4.x host accepts majors 1, 2 and 3 as well as `^4`. The host
   release's packaging
   emits `host-sdk-facts.json` from the packaged app facts; the mirror ops job automatically
   derives `plugin-sdk/host-release-evidence/<hostVersion>.json` (pinned release feed, artifact,
   sha512, release metadata, asset digests, source commit and packaged SDK facts) from the
   published non-draft stable release and delivers it to the mirror. Both
   `node scripts/publish-unreleased.mjs --check-host-first` and the separate
   `host-first-check.yml` workflow are read-only; they refuse 3.8.0 against the current evidence
   until a verified published stable host artifact carries SDK >= 3.8.0. The publish-only job
   enforces the same check before publishing, re-verifying the evidence's release provenance.
2. **Guarded publish.** Pack the three packages once, run the consumer rehearsal against those
   exact tarballs (`SDK_PACKED_DIR=<dir> SDK_CONSUMER_EVIDENCE_OUT=<file>` with the rehearsal spec),
   and build the evidence record with
   `node plugin-sdk/scripts/record-consumer-evidence.mjs --results <rehearsal results> --results
   <host-gate results> --candidate <packed dir> --out
   plugin-sdk/release-data/consumer-evidence/3.8.0.json`. The comparator runs with
   `--evidence` against the npm baseline, the tracked host-gates history for that baseline version
   and the mirror-delivered `release-data/host-gates/current.json` derived from the pinned source
   commit, and must report zero `major` and zero `hold`. The tracked consumer evidence binds the exact candidate tarballs;
   when candidate bytes change, rerun the rehearsal and record the new evidence rather than
   hand-editing it. Publish only through the mirror's trusted-publishing `publish.yml`
   workflow when a fresh push to `master` lands after the host release is out: its read-only
   verify job builds, checks and digests the artifacts, and its publish job re-checks the digest
   manifest and host-first provenance and preflights all three packages before publishing direct
   under `latest`. The mirror delivers the host evidence automatically, so the first 3.8.0 publish
   happens with no manifest edit and no human step once the 3.8.0 host release publishes. Never
   publish a package folder by hand. Manual rehearsals (`workflow_dispatch`) are read-only dry
   runs with no publish path and no authority to establish a failure; reruns have neither. Only a
   fresh first-attempt push run on `master` can publish or establish a failure. A bounded
   deterministic retry record under `release-retries/<candidateKey>.json` is the only automatic
   recovery road for an interrupted release. A retry happens only after a confirmed failed
   first-attempt push publish at the recorded commit: the mirror reads the recorded attempt SHA
   through the GitHub API for fresh `push` runs on `master` at that exact commit and counts only
   attempt 1 whose `verify` job succeeded and whose `publish` job concluded `failure`. Unknown,
   unavailable, active, cancelled, skipped, success and manual/rerun states hold with a named
   reason and never push a retry. If the tip moved, the current tip must also return a complete
   empty publish-run list (all pages read; `total_count` 0 or every validated row excluded as
   non-matching, with no valid fresh push run); any run on the current tip, an unavailable or
   malformed read, a count mismatch or a page cap hit holds with a named reason. Before each retry
   write it revalidates the candidate integrities and candidate key, decision digest and state,
   consumer evidence digest, eligible stable host and host evidence key, original baseline and
   registry state for all three packages; the same candidate, evidence, host, baseline and
   decision continue on the new tip, while any change holds with a named reason. Concurrent or
   in-flight runs wait behind a durable lease/backoff, registry propagation lag waits instead of
   duplicating, attempts are capped at three with one deduped notice on exhaustion, and every
   mismatched, stale, forged or invalid evidence state is held with a named reason. Consumer
   evidence records bind by candidate integrity, finding id and evidenceDigest, so host-only spec
   files excluded from the mirror do not need to exist there for evidence to lower findings;
   evidence proves only executed passing cases, never lowers a `hold` or a removed export, and
   never whitelists a break. Release prep records an empty consumer evidence file for the next
   compatible version only when no finding has `needsEvidence`; a finding that needs executed
   consumer evidence still requires real records. A compatible release passes without a decision
   file; a local `--dry-run` exercises artifacts and compatibility without publishing anything.
3. **Activation.** The mirror sync is the existing, live mechanism; release-prep automation
   ships inactive (`releasePrep` stays `false`) and does nothing until explicitly enabled. After
   3.8.0 is verified on npm (versions, integrity, a real install, dependency ranges and
   provenance), turning release-prep on is a separate change. Once active it may submit only
   compatible (`none`/`patch`/`minor`) candidates as deterministic version-only patches through
   the normal finish road; it never submits a `major` or `hold`, never publishes and never
   activates anything. Nothing auto-releases today: release preparation is off; a verified
   published STABLE host carrying SDK >= 3.8.0 must be published first (experimental hosts never
   qualify; newest stable by semver, each file validated, invalid files isolated and reported,
   check fails closed on conflict, rollback or no valid host); landing and the dependency approval
   are still pending; and there is no `plugin-sdk/release-decisions/3.8.0.json` decision record and
   no override.

**Offline verification core.** The Omniscio host can run the same release checks without a network
or registry: it verifies a provided sealed input contract against trusted pins held outside the
candidate repository (pinned pnpm 11.17.0, the three 3.5.0 baseline tarballs, and the isolated
pnpm content-addressed dependency store bound to the staged lockfile, `.npmrc`, workspace,
platform and toolchain; missing or unverified pins block), requires an explicit isolated runner
for candidate host-gate derivation, offline frozen install, build, test, pack and consumer suites
(refusing before untrusted execution when no runner is supplied), materializes the pinned export
and only the rooted pinned tooling dependency closure from `toolingCommit` (a trusted commit
proven distinct from the pinned candidate source; no whole-repo snapshot; a missing pinned root
or dependency refuses before execution), requires the target
package versions to match and sit above 3.5.0, and derives baseline host gates from fixed commit
`7555dd87bbb5063568666de53e2686896f52a2b2` through the trusted snapshot generator. Candidate
host gates must be inline JSON returned by the isolated runner with evidence binding the exact
candidate commit and the digest verified by the trusted parser; a path, missing evidence or
mismatch refuses. The runner must report explicit success for install, build, test and pack, and
the verifier rechecks the pack set before and after both consumer suites and after comparison. It
records fresh consumer evidence only in a private receipt directory and compares against 3.5.0
with the trusted baseline. Comparison and release eligibility are reported separately; eligibility
always stays `not-eligible` (`host-first-unproven`) because authoritative trusted proof of actual
stable publication tied to source and packaged facts is not supported yet, and no self-supplied
digest or override verifies. The core has no publication capability and writes no tracked
evidence, decision or migration file; stale or missing decisions keep the completed report and
required bump. The core's `cliSummary` codes are 0 completed+eligible, 3 completed+not-eligible,
4 refused, 2 usage and 5 crash; these are distinct from CLI exit codes, and the CLI supplies no
isolated runner, so full verification mode refuses before candidate execution at the
isolated-runner boundary. Both the offline entry (`scripts/plugin-sdk-offline-verify.mjs`) and
`release-verify --candidate-dir` exit 0 on a verified comparison even while the result stays
`not-eligible` and publication is held; exit zero is never permission to publish.

## Cutting a release

1. **Bump all three `package.json` versions** to the new number in one commit. Never stagger
   them — a partial bump is how `dev-shell` drifted to `1.0.0` while the others were at `1.0.7`.
2. **Regenerate the SDK's facts** from the Omniscio repository root:
   `npm run scripts:run -- plugin-kit:generate`. It writes only into
   `packages/sdk/src/generated/`, which the Omniscio repository keeps untracked, so there is
   nothing to commit — the mirror sync commits that output alongside the folder. The host's
   plugin-SDK contract version is generated from `packages/sdk/package.json`; never hand-edit it.
3. **Turn `## [Unreleased]` in `CHANGELOG.md` into the new version's section.** If a previous
   version was stamped but never published, say so and tell upgraders to read the skipped section
   too — the registry's `latest` is the only version anyone actually has. (`1.1.0` was stamped,
   changelogged and never published; `1.2.0` had to carry its breaking `PluginDb` change forward.)
4. **Run the consumer rehearsal and the comparator** against the published baseline, the packed
   candidate set and both host gates files, passing the evidence file built from those exact
   candidate bytes. A compatible candidate reports zero `major` and zero `hold`. If the report
   still requires a major bump, a confirmed `major` break is announced once to the planner; a
   `hold` is recorded as `held-for-investigation` (never announced as a break), and both need the
   planner's decision and a migration record before release. Never force a lower bump.
5. **Only a `major` or `hold` release writes a decision file**
   `plugin-sdk/release-decisions/<version>.json` from the comparator report and the approved
   migration, only after the planner approves it. An intended major also writes its migration
   record at `plugin-sdk/release-migrations/<version>.json` as described under *Cutting a major
   release* below and passes the comparator with `--decision` and the migration record before
   landing. Run `verifyDecision` against the exact candidate tarballs and tool bytes before
   landing. A compatible release lands its evidence file and no decision file.
6. **Land it on `master`** through the app's normal landing flow, as one commit touching only
   `plugin-sdk/` (plus the regenerated facts). The mirror sync carries the folder, any evidence
   file and any decision file to the public repository.
7. **Let the publish job run, then check npm** using the steps under *Checking a release on npm*
   below rather than assuming the workflow did what it said. Only a fresh first-attempt push run on
   `master` carrying the release commit runs the publish job; no manual dispatch or rerun
   publishes or can establish a failure. A manual dispatch (`workflow_dispatch`) is rehearsal
   only: a read-only verification and dry-run with no publishing authority.

To rehearse without publishing, start the mirror's **Publish** workflow by hand: the verify job
builds, typechecks, tests, packs and checks the artifacts, and the rehearse job runs the host-first
check and dry-run publish from those bytes with read-only permissions. The publish-only job is
skipped, so it never publishes or moves a dist-tag. Manual rehearsals (`workflow_dispatch`) are
rehearsal only and have no publishing authority and no authority to establish a failure; the same
goes for reruns. Only a fresh first-attempt push run on `master` can publish or establish a
failure. The **Host-first check** workflow by hand runs the read-only host ordering check against
`host-release-evidence/`. For a read-only drift report that needs no publishing credentials, run
the **Release readiness** workflow by hand or run `node scripts/check-release-readiness.mjs`
locally after a build.

## When a release goes wrong

Everything here uses the same trusted-publishing identity, so no new npm token, login or secret is
ever needed. Fix the state by pushing a fresh commit to `master` that touches a watched path (or
let the bounded retry record run after a confirmed failed first-attempt push publish); manual
rehearsals (`workflow_dispatch`) and reruns cannot publish or establish a failure; never publish
by hand.

- **Partial publish** - some of the three packages are on npm and another failed. A workflow
  re-run and a manual dispatch cannot enter the publish job and have no authority to establish a
  failure; push a fresh commit to `master` touching a watched path (for example a new manifest or
  host-evidence commit), or let the bounded retry record proceed after a confirmed failed
  first-attempt push publish at the recorded commit, to run a new publish job. It skips every
  version npm already has with matching bytes and publishes only the missing ones in dependency
  order directly under `latest`, so a fresh push converges. No new decision is needed unless the
  candidate bytes changed.
- **Partially moved `latest`** - because direct publishing is non-atomic, a failed run can leave
  `latest` at the new version on the packages already published and the old version on the rest.
  Push a fresh commit to `master` touching a watched path to run a new publish job; the remaining
  direct publishes move the rest of `latest`. Confirm with
  `npm view <name> dist-tags --json`. Never try `npm dist-tag add` with the OIDC identity (npm's
  OIDC token does not grant dist-tag rights) and never use a hand-made token. If all three
  versions published but a tag is still wrong from a failed run, a rerun cannot enter the publish
  job (it has no publishing authority and can never establish a failure) and cannot move a tag;
  correct it on npm's side with the owner's account.
- **Registry lag** - a read right after publishing may still say `E404` or list old dist-tags.
  Re-run the read-only readiness or verify job after a minute. The publish script treats only a
  real "not found" as missing and stops on any other lookup error; when the version appears the
  script skips it, so a fresh first-attempt push run cannot double-publish, and a manual rehearsal
  or rerun never enters the publish path at all.
- **Tampered or stale artifact** - if the packed bytes do not match the candidate the decision was
  built from, or the digest manifest, decision tool digest or finding set no longer matches, the
  publish job's preflight refuses before anything is published. Do not edit the decision file to
  make it pass: rebuild the decision from the exact new inputs and get the planner's approval for
  the changed migration, or fix the branch so it matches the approved inputs.
- **Host-first refusal** - the publish job or `--check-host-first` reports `host-first ordering
  refused` because no released host artifact in `host-release-evidence/` carries SDK >= the target
  version, or the evidence's release provenance does not verify. Do not hand-edit the evidence or
  bypass the check: ship a host release carrying the packaged facts asset and let the mirror ops
  job derive and deliver its evidence. The mirror's fresh push to `master` touching
  `host-release-evidence/**` runs the same guarded publish job for the unchanged package version
  with no new manifest edit and release-prep off; once the new evidence passes host-first, only
  missing versions publish and a later fresh push skips the versions npm already has with matching
  bytes. Hand-inserted evidence in the source folder is ignored and never delivered.
- **Stale source ref** - the mirror builds from its committed tree, never a working tree, and the
  publish job refuses to publish when the branch tip moved past the commit it is building. Let the
  mirror sync finish (or re-run the mirror ops sync job, which is not the publish workflow) so a
  fresh push lands, and never push straight to the mirror by hand.

## Integration boundaries

Each external integration has one owning module; no other release module builds raw GitHub, npm
or `/alert` calls:

- **GitHub repository write**: `scripts/ops/plugin-sdk-mirror.mjs` owns the fast-forward
  `pushCommit` to `github.com/jlstradingco/amc-plugin-sdk` and the GitHub API calls for recovery
  (`publishStatusReader` via `scripts/lib/gh-api.mjs`). `scripts/ops/plugin-sdk-host-evidence.mjs`
  owns reading the host release feed JSON for host evidence derivation.
- **GitHub read/re-verification**: `plugin-sdk/scripts/host-evidence.mjs` re-verifies release
  feed/facts over the injected `fetchImpl`; `plugin-sdk/scripts/publish-unreleased.mjs` delegates
  host-first checks to that module and never calls GitHub directly.
- **npm reads and writes**: `scripts/ops/plugin-sdk-mirror.mjs` and
  `plugin-sdk/scripts/publish-unreleased.mjs` run `pnpm`/`npm` through their argv-only tool runners
  (the shared `plugin-sdk/scripts/node-tool-entry.mjs` resolves the JavaScript entry beside the
  running Node installation; `process.execPath` plus the resolved entry runs with `windowsHide`,
  never a command string). The public package `@omniscio/plugin-cli` owns its own typecheck
  fallback in `packages/cli/src/lib/tsc.ts` and resolves `npx-cli.js` the same way.
- **Local alerts**: `scripts/ops/plugin-sdk-mirror.mjs` (`sendRecoveryNotice`) and
  `scripts/ops/plugin-sdk-release-prep.mjs` notices both go through `scripts/lib/cli-alert.mjs`
  `postCliAlert` to `POST /alert`, sending only `contentType`, `dedupKey`, `title` and `text`.
- **Comparator helpers**: `plugin-sdk/scripts/release-decision.mjs` owns `canonicalJson` (one
  undefined rule: object properties with `undefined` are omitted; array entries and a top-level
  `undefined` serialize as `null`), semver parsing/comparison and digests;
  `plugin-sdk/scripts/release-evidence-schema.mjs` owns consumer-evidence schema/validation;
  `plugin-sdk/scripts/host-sdk-facts-schema.cjs` owns host-fact constants shared with the
  electron-builder artifact hook; `plugin-sdk/scripts/release-packages.mjs` owns package names
  and version-file paths; `plugin-sdk/scripts/node-tool-entry.mjs` owns tool-entry resolution.

## Checking a release on npm

Do all of these once a release has published; each one proves a different promise.

1. **Versions and integrity.** For each of the three packages, read the published version and its
   integrity hash, and confirm they agree across the three:
   ```sh
   npm view @omniscio/plugin-sdk@3.8.0 version dist.integrity
   npm view @omniscio/plugin-cli@3.8.0 version dist.integrity
   npm view @omniscio/plugin-dev-shell@3.8.0 version dist.integrity
   ```
2. **A real install into an empty folder.** This is the check that matters: it catches a broken
   tarball, a literal `workspace:^` range or a missing dependency that reading metadata cannot.
   ```sh
   mkdir sdk-release-check && cd sdk-release-check
   npm init -y
   npm install @omniscio/plugin-sdk@3.8.0 @omniscio/plugin-cli@3.8.0 @omniscio/plugin-dev-shell@3.8.0
   npm ls @omniscio/plugin-sdk @omniscio/plugin-cli @omniscio/plugin-dev-shell
   npm audit signatures
   ```
   Delete the folder when done. `npm audit signatures` checks the registry signatures and the
   provenance attestations npm recorded when the workflow published the tarballs.
3. **Real dependency ranges.** `npm view @omniscio/plugin-cli dependencies` must print concrete
   version ranges, never `workspace:^`.
4. **Provenance on the page.** Each version's npm page names the mirror commit and the GitHub
   Actions run that built it. The commit should be the mirror sync of the release commit.

## The 3.8.0 release - one-off notes

3.8.0 was never published; what follows is its history, and 4.0.0 follows [Cutting a major release](#cutting-a-major-release).

As of 2026-12-22 npm's `latest` is `3.5.0` for all three packages, while the committed versions in
this folder are **4.0.0**, the first artifact to publish after 3.5.0. **3.6.x, 3.7.x, 3.8.0 and
3.8.1 were stamped here but never published.** 3.8.0 was not a compatible minor over the stamped
3.6.0/3.7.x line: it moved the public zod range back to 3, restored the 3.5.0 `postAlert` return
shape for the 3.5.0 option shape, and restored command failure code `'failed'` with additive
`causeCode`. The narrowing of `license.type` to `'free'` came after the 3.8.0 stamp and is a
breaking change of 4.0.0. Release notes must tell upgraders from
3.5.x to read the 3.6.0, 3.7.0, 3.7.1 and 3.8.0 sections too, because 4.0.0 carries their changes
and the breaking changes listed in the [4.0.0] section.

3.8.0 restored parts of the 3.5.0-era surface but was not a compatible release:

- **Zod stays on the public 3 surface** (`zod` range `^3.23.0`) for the SDK's public types; the app
  keeps its own Zod 4 internally. The manifest schema returned to Zod 3 types but is not fully
  additive over 3.5.0: `license.type` accepts only `'free'` in 4.0.0, so a 3.5.0 manifest declaring
  `paid` or `trial` is rejected; a 3.5.0 manifest with `license.type: 'free'` still parses.
- **Electron stays 39-compatible** on the dev shell's side (`^39.0.0 || ^44.9.1`); the app keeps
  its Electron 44 and is not downgraded.
- **Old exports, signatures, sync APIs, return/error contracts, testing mocks and CLI defaults are
  back** where safe: the compact `WidgetSpec` interface and its `BridgeWidget.set` overload stay
  (rich specs and selectors remain as `CompactWidgetSpec`, `RichWidgetSpec`, `AnyWidgetSpec`, and the
  second overload); `ctx.inbox.postAlert` keeps `Promise<void>` for the 3.5.0 option shape and
  returns `PluginAlertAck` only with `acknowledge: true` (the new options are additive); command
  failures reject with `CommandError` code `'failed'` again with any specific code exposed as
  additive `causeCode`; the test harness matches the 3.5.0 defaults; deprecated CLI doctor exports
  and compatibility overloads stay callable; tightened package/validate/preflight/build/test
  defaults warn and keep `--strict` as the opt-in failure; and the sync `runPluginBuild` signature
  stays available.
- **Consent behaviour stays secure.** Nothing restores automatic sending or a consent bypass:
  `session.launchWithDraft` accepts `autoSend?: boolean` again only as a deprecated, ignored field
  so 3.5.0 code compiles, and keeps the draft in the composer for the person to send. The 3.5.0
  SDK declared `autoSend` and its stale JSDoc claimed immediate submission, but the 3.5.0-era
  host bridge schema already stripped the field and left the draft unsent; the accepted type is
  restored, the automatic-send behaviour is not. A finding whose old behaviour cannot be supported
  safely stays isolated and remains a named `major` blocker, and real permissions and host
  enforcement are never relaxed for old manifests. `REQUIRED_PERMISSION_PARTNERS` is restored as
  a deprecated data-only export with its exact 3.5.0 value and type: it is inert data, no
  permission-pairing validation or enforcement exists anywhere, and it changes no consent.
- **Old-consumer evidence is executed, never hand-written.** The consumer rehearsal builds and
  runs real 3.5.0-era examples, the bundled palette-creator `^3.6.0` manifest, a
  marketplace-style `^3.5.0` plugin (including the old optional `autoSend` usage with the draft
  still unsent), a bare 3.5.0 floor manifest, the dev-shell's synchronous `runPluginBuild`, mock
  bridge, mock context and shipped shell assets, and a fresh `create` scaffold against the packed
  candidate tarballs. Every finding lowered below `major` names its executed spec case in
  `plugin-sdk/release-data/consumer-evidence/3.8.0.json`; any finding without that executed
  evidence stays `major`.

Deferred to 4.0.0 (not part of the compatible 3.8.0):

- Removing `autoSend` from `session.launchWithDraft`'s TypeScript type. The field is deprecated and
  ignored in 3.8.0; removing it from the type waits for 4.0.0.
- Removing the legacy compact `WidgetSpec` interface and its `BridgeWidget.set` overload; both stay
  in 3.8.0 so 3.5.0 code compiles.
- Removing the `Promise<void>` `postAlert` overload; it stays in 3.8.0 and a future major can make
  the acknowledgement the only return shape.
- Zod 4 public types. The SDK range stays `^3.23.0`; moving to Zod 4 waits for 4.0.0.
- Dropping Electron 39 support from the dev shell. Its manifest accepts `^39.0.0 || ^44.9.1`;
  narrowing that range waits for 4.0.0.
- Any new breaking host-gate requirement that cannot be supported safely for old manifests stays a
  named `major` blocker rather than being relaxed; real host enforcement stays in place for 3.8.0.

Host-first ordering applies to 3.8.0: an Omniscio host release whose generated contract
(`AMC_PLUGIN_SDK_VERSION`) is 3.8.0 must ship first, because the 3.8.0 CLI scaffolds
`sdkVersion: "3.8.0"` and the current host releases (3.6.0 on `v0.1.139`, 3.7.1 on
`v0.1.140-exp.6`) refuse that plugin. Evidence for each qualifying host release is derived
automatically from its published release assets by the mirror ops job; no hand-written evidence
file is committed. **Publication is guarded by the comparator and the executed
consumer evidence, not a planner decision file**, because 3.8.0 is compatible; no
`release-decisions/3.8.0.json` is written for it. Nothing in this readiness work publishes or
enables the release-prep automation; activation is a separate change after 3.8.0 is verified on
npm.

**Real release prerequisites - nothing auto-releases today.** Release preparation (`releasePrep`)
is off. A verified published STABLE Omniscio host carrying SDK >= 3.8.0 must be published first;
experimental hosts never qualify, the newest stable host is picked by semver, each evidence file
is validated, invalid files are isolated and reported, and the check fails closed on conflict,
rollback or no valid host. Landing of this change on `master` and the dependency approval are
still pending. There is no `plugin-sdk/release-decisions/3.8.0.json` decision record and no
override. Manual rehearsals (`workflow_dispatch`) and reruns have no publishing authority and can
never establish a failure; only a fresh first-attempt push run on `master` can publish or establish
a failure.

## npm's side

Each of the three packages names one trusted publisher: GitHub Actions, `jlstradingco` /
`amc-plugin-sdk` / `publish.yml`, allowed to publish directly. Publishing access is set to
"Require two-factor authentication and disallow tokens", so no key can publish, even a leaked one.

- **Never rename `publish.yml`** or move the mirror: npm matches the workflow filename and the
  repository exactly, and a mismatch refuses every publish.
- A **new** package needs its trusted publisher added on npm before its first automated publish,
  and npm expires a trusted-publisher entry that is not used to publish within 2 days of its
  creation — create it on the day of the release that first uses it.
- The `omniscio` npm organization owns the `@omniscio` scope.

## After publishing

1. **Tag it in the Omniscio repository** — `git tag plugin-sdk-vX.Y.Z` on the release commit.
   The mirror carries no tags, so this tag is the only record of which commit shipped which
   version. Never push it to GitHub without the owner's say-so.
2. **Sweep the version drift.** Places that pin a published range — `examples/*/package.json` and
   any README that names the current version — can only move once the version exists on npm. Land
   that as a follow-up commit (`docs: sweep SDK version drift after the X.Y.Z release`). For a
   **major** release, move the examples' package pins and README minimums in the release commit
   itself: an old caret range rejects the new major, and the kit's own tests
   (`examples-validate`, `examples-install-the-cli`, run in the publish workflow's verify job)
   fail until they move.
   **Never sweep a manifest `sdkVersion`** — not in `examples/*/manifest.json`, not in the docs,
   not in `packages/cli/src/commands/create.ts`. It names the Omniscio host's plugin-SDK contract
   (`AMC_PLUGIN_SDK_VERSION` in the Omniscio repository's `src/shared/plugin-sdk-version.ts`, which
   is generated from `packages/sdk/package.json`), and the host reads a bare version as a minimum.
   A plugin moved past the contract of the app its author runs is hidden by that app. The scaffold's
   npm range (`buildPackageJson` in the same file) follows this package: raise it in the release
   commit of a new major.
3. **Reconcile the published surface the examples are checked against.** The SDK's permission list
   is generated from the host's `src/shared/plugin-permissions.ts`, so the workspace builds with a
   permission the moment the host gains one — while every example pins a PUBLISHED range and a
   copier's `npm install` brings the published kit. The record
   `packages/cli/src/__tests__/fixtures/published-sdk-surface.ts` bridges the two: it carries the
   kit version and **the last published release's** permission list. Every permission the
   workspace has and that list does not is treated as unpublished, so a permission the host gains
   is covered the day it lands rather than when someone remembers to record it. **In the release
   commit itself** (the version bump the mirror publishes afterwards), set `PUBLISHED_PERMISSIONS`
   to the workspace SDK's `PLUGIN_PERMISSIONS` — the list that release ships. The record's version
   is read from the SDK's own `package.json`, so there is no number to bump, and
   `host-sdk-contract.test.ts` fails while the two permission lists differ.
   **The record follows the published ARTIFACT, never the changelog.** Measured 2026-11-13: the
   `3.5.0` section above lists `boards.write`, `tasks.read` and `tasks.write` as added, while the
   published `@omniscio/plugin-sdk@3.5.0` tarball's `dist/generated/sdk-facts.js` carries 43
   permissions and none of those three. A kit an author installs is the truth here — those three are
   correctly treated as unpublished until a release really ships them, so check
   `npm pack @omniscio/plugin-sdk@<version>` when the record and this file disagree.
   In that same commit, rewrite the **Requirements** paragraph of every example whose permission
   just became published: drop the "no published kit carries it yet" wording, keep the
   `Requires @omniscio/plugin-sdk X.Y.Z or newer` line. An example that needs a permission no
   published kit carries keeps that line in its README and names the permission; that is what makes
   a fresh copy honest about the version it needs instead of dying at
   `Manifest validation failed`.

## Cutting a major release

An intended major release is `major` only when the new package version's major is strictly above
every published baseline major (for example 4.0.0 over npm 3.5.0). A `major` finding against a
version inside the same major line stays refused; never force a lower bump, and a `hold` is never
accepted by this road.

1. **Build passes first.** Bump all three `package.json` versions to the new major in one commit,
   update `CHANGELOG.md` with a migration note for every breaking finding that tells plugin authors
   what changed and what to do, and make the build, typecheck, tests and pack pass.
2. **Stable host release carries it.** A host on SDK major 4 serves the older declared ranges
   (majors 1, 2 and 3) as well as `^4`, while a `^5` range stays refused. A published stable
   Omniscio release carrying SDK >= the target (whatever its SDK major) must ship before the SDK
   packages; a 3.x host never qualifies a 4.0.0 release, and no publish run can succeed before
   that host release exists.
3. **Fresh safety panel before new records.** A safety panel's sign-off covers only the digest it
   read; new or refreshed decision, migration, host-gates or evidence records need a fresh safety
   panel before they are cut.
4. **Cut the records from one exact commit.** On one commit, write the migration record
   `plugin-sdk/release-migrations/<version>.json` with `schema`
   `omniscio.sdk-release-migration/1`, `targetVersion`, `migrationId`, public `notes`, and one
   `{ findingId, reason, migration }` entry for every comparator finding whose severity is
   `major` (its digest is `sha256Hex(canonicalJson(record))`); regenerate
   `release-data/host-gates/<version>.json` fresh from that commit if it is not published yet;
   rerun consumer evidence against the exact packed candidate; run the comparator against the npm
   baseline, the packed candidate and both host gates files; build and verify the decision with
   `buildDecision` using `migrationId` and `migrationDigest`, write it to
   `plugin-sdk/release-decisions/<version>.json`, and rerun the comparator with
   `--evidence --decision --migration` requiring exit 0. `verifyDecision` and
   `verifyMajorAcceptance` must pass against the exact candidate tarballs and tool bytes; no
   worker or automation writes these files.
5. **Publish before the kit bytes change again.** The decision binds exact candidate bytes, host
   gates, evidence and tool bytes, so any later kit change makes it stale. Publish before the kit
   bytes change again; how that window is kept (a pinned mirror commit, or a hold) is decided per
   release. Land through the normal road: the mirror carries the migration record and the decision
   to the public repository, and the publish job runs the same comparator and publish gate.

## Never bump the SDK to a new major without the host

The host's plugin-SDK contract (`AMC_PLUGIN_SDK_VERSION`, generated into
`packages/sdk/src/generated/sdk-facts.ts`) is read from `packages/sdk/package.json`. Moving the
package to `4.0.0` changes that constant to major 4, so the host's compatibility rule must cover
older declared ranges first: a 4x host still serves plugins asking for majors 1, 2 and 3 (a 5x
range stays refused). Ship a rename or an additive change as a minor; raise the major only together
with the host's compatibility rule, and run the plugin-compatibility tests with `^1`, `^2`, `^3`,
`^4` and bare pins.

## The old `@agent-mc/*` names

The packages were published as `@agent-mc/plugin-sdk`, `@agent-mc/plugin-cli` and
`@agent-mc/plugin-dev-shell` up to 3.3.0. Those versions stay on npm, untouched, so every plugin
pinned to them keeps installing. An `@agent-mc` maintainer marks them as moved (this changes no
installed plugin; it only prints a notice on install):

```sh
npm deprecate "@agent-mc/plugin-sdk@*" "Renamed to @omniscio/plugin-sdk — the same SDK; 3.3.0 keeps working"
npm deprecate "@agent-mc/plugin-cli@*" "Renamed to @omniscio/plugin-cli (it still answers to amc-plugin)"
npm deprecate "@agent-mc/plugin-dev-shell@*" "Renamed to @omniscio/plugin-dev-shell"
```

Never publish a new version under the old names: a forwarding package would be picked up by every
existing `^3` plugin on its next install, swapping its code for something it never asked for.

## The plain command names are held

The unscoped `omniscio-plugin` and `amc-plugin` packages (0.0.1) belong to the `omniscio`
organization's account. Each only prints "install `@omniscio/plugin-cli`" and exits 1, so an author
who types `npx omniscio-plugin` without the CLI installed never runs a stranger's code.

## Version numbering

Semantic versioning, against **what is on npm** — not against the last number committed here. A
stamped-but-unpublished version is not a release.

A breaking change is anything that makes a previously-compiling plugin stop compiling or stop
working under the host contract: removing or narrowing an exported type, tightening the manifest
schema, changing a method signature, or a host gate that tightens an existing method's permission
requirement (such as `getWebAuth` requiring `auth.actAsUser`). Adding a type, adding a permission
to the valid set, widening a parameter type, adding a host-provided member, adding an optional
field, or changing only unenforced partner data is a minor, patch or none - never a major.
