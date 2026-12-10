# Architecture rules

These rules apply to structural and cross-subsystem changes. [AGENTS.md](../../AGENTS.md) contains the global
constraints; [ARCHITECTURE.md](../ARCHITECTURE.md) describes the current
implementation; [DEPENDENCIES.md](DEPENDENCIES.md) specifies dependency checks; [DECISIONS.md](DECISIONS.md) records
accepted ownership decisions. Distinguish current code, accepted policy and proposed migrations. Legacy violations are
not exceptions for new code.

## 1. Ownership and cohesion

Assign each responsibility one semantic owner. Identify what the component represents, which invariants it maintains,
who controls its lifecycle and why it changes. Choose the owner before choosing a file or dependency. Existing location,
number of callers and convenience alone do not establish ownership.

Keep code that changes for the same reason together. Separate responsibilities that change for independent reasons when
doing so reduces coupling or makes navigation clearer. A feature should be understandable without reading unrelated
implementation details. Avoid both god modules and excessive fragmentation.

Use this placement order:

1. Extend an existing cohesive implementation owned by the feature.
2. Create a focused file within that feature when it has a distinct responsibility.
3. Extract an independently meaningful subsystem only when it has its own coherent responsibility and stable boundary.
4. Share a component when its semantics and dependency direction justify shared ownership, not merely because two call
   sites look similar.

Keep one authoritative implementation of a responsibility. Separate genuinely different concepts even when their current
fields look identical. Do not duplicate models or introduce conversion layers solely to remove a dependency edge.

## 2. Dependencies and architectural boundaries

Use the dependency policy to evaluate both direct and transitive dependencies. Higher-level orchestration may consume
lower-level capabilities; lower-level capabilities must remain independent of the orchestration using them. Treat
independently meaningful subsystems as graph vertices. File ownership and module declarations are not dependency edges.
Mutual references within a cohesive subsystem are acceptable when they do not violate a defined internal boundary; do
not merge unrelated subsystems just to hide a cycle.

Before adding or changing a cross-subsystem dependency:

1. Identify the exact symbol or capability needed and its owner.
2. Check the documented interface, source consumers and permitted direction.
3. Determine whether the dependency creates a cycle, including a path through other subsystems.
4. If the direction is wrong, examine ownership before introducing indirection.
5. Verify the resulting graph and document any changed boundary.

Resolve incorrect dependency direction using the simplest appropriate approach: correct misplaced ownership; use an
existing interface; separate a cohesive independent responsibility; introduce minimal dependency inversion when behavior
genuinely requires it. A trait, callback, event or channel is justified by the actual behavior and ownership boundary it
provides, not by its ability to hide an import. Account for global state, runtime calls, Tauri events, service locators
and re-exports when assessing coupling.

Keep optional integrations outside core implementation in the target architecture. An integration may consume a stable
core state or event interface; composition code wires them together. Prefer a narrow existing mechanism over a generic
event bus or plugin framework. Do not expand legacy integration coupling while it is being removed.

## 3. Types and contracts

Place feature state, configuration, errors, requests, responses, enums and internal representations with their semantic
owner. A type may be shared through the owner's public interface without becoming globally owned. Inspect consumers,
required dependencies, serialization and persistence before moving a type.

Foundational music types represent concepts independent of feature implementation. Keep their modules independent of
higher-level subsystems. Do not move feature types to root `types.rs` merely to break cycles. Examples: `Song` is a
general music entity; `PlayerState` and `RepeatMode` are playback contracts. Existing root types whose ownership has not
been reviewed stay in place until a focused migration is justified.

Provider-facing contracts describe capabilities or data produced by external providers. Keep them independent of
coordinating features. Distinguish individual provider results from aggregate results that carry orchestration policy
such as ranking, combined pagination, warnings or cross-source deduplication. Do not merge types solely because their
serialized names overlap.

Preserve supported contracts during moves: field names, derives, enum representations, database mappings, defaults,
trait implementations, serialized shape and frontend IPC. Update internal callers rather than keeping a re-export from
an incorrect owner that preserves a forbidden dependency. If removing an old path would break a supported external Rust
API, request a decision before breaking that API.

## 4. Shared infrastructure

Place generic low-level mechanisms with demonstrated independent use in `infra/` (e.g. `infra/cache.rs`). Infrastructure
must remain independent of application-specific types, state, policy and providers. It may use the standard library,
appropriate external dependencies and other generic infrastructure. Keep domain policies (e.g. cache expiration
duration) with their consumers.

Prefer focused names such as `cache`, `encoding`, `paths` or `process`. Avoid adding vague `utils`, `helpers`, `common`,
`misc`, `shared` or `core` dumping grounds. Existing generic modules require the same ownership review when extended. Do
not generalize a local implementation for hypothetical future use. A justified generic mechanism can serve two
independent Rust consumers; frontend sharing follows the separate convention in AGENTS.md.

## 5. Interfaces and visibility

Expose an intentional interface from each substantial subsystem. Prefer explicit re-exports of selected symbols from the
owning parent module; a deliberately exposed cohesive submodule is also an interface. Keep internal implementation paths
private where practical. Avoid glob re-exports and mechanical exposure of every symbol.

Use private visibility by default. Use `pub(super)` for the parent scope, `pub(in crate::feature)` for a specific
ancestor scope, `pub(crate)` for a crate-wide contract and `pub` for an intentional external API or demonstrated
requirement. Check macros, conditional compilation and integration tests before changing visibility. A compiler error is
a reason to inspect the consumer and boundary, not to expose implementation indiscriminately.

When a consumer needs additional functionality, confirm that the capability belongs to the provider subsystem and the
dependency is allowed, then extend the interface minimally. Keep Tauri command registration and intentional exports
working.

## 6. Source layout and names

Organize by feature and semantic responsibility. Use technical subdivisions within a feature when they describe actual
internal roles. Keep the Rust root for entry points, foundational responsibilities and independently meaningful
subsystems; a single cohesive root file can be appropriate. Use `mod.rs` for directory-based Rust modules, align logical
and filesystem hierarchy, and avoid `#[path]` unless justified. Keep module entry points focused on declarations,
interfaces and small cohesive implementation.

Use names that communicate the responsibility without repeating parent context. For example, `discord_presence/rpc.rs`
is clearer than `discord_presence/discord_rpc.rs` if the rename is otherwise warranted. Avoid ambiguous `manager`,
`handler`, `service`, and `helper` names where a precise alternative exists. Keep terminology consistent. Apply these
rules to new work; do not rename unrelated files opportunistically.

Review size as a signal rather than a target:

| Size                            | Action                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------- |
| 1–4 immediate directory entries | Normally keep flat                                                              |
| 5–8 entries                     | Comfortable default                                                             |
| 9–12 entries                    | Review grouping opportunities                                                   |
| More than 12 entries            | Investigate distinct responsibilities                                           |
| More than 20 entries            | Explicitly evaluate decomposition                                               |
| Up to 300 implementation lines  | Normally comfortable                                                            |
| 300–500 lines                   | Review cohesion                                                                 |
| 500–1,000 lines                 | Investigate separable responsibilities                                          |
| More than 1,000 lines           | Evaluate decomposition; record rationale if retained during a structural review |

Exclude directory entry-point files from entry counts. Evaluate files/directories when affected by structural work, not
as an obligation to rewrite unrelated legacy code. Split only along meaningful boundaries. Every nesting level must
convey useful information. Prefer a cohesive large file over a collection of fragments that require constant
cross-navigation.

## 7. Orchestration, frontend and IPC

Keep application composition and lifecycle wiring in entry points such as `lib.rs`. Tauri commands receive and validate
requests, access state, call the owning feature and adapt responses/errors. Keep substantial domain behavior independent
of IPC where practical. Give cross-feature workflows an explicit owner; shared participation does not justify mutual
dependencies.

Keep frontend behavior with its owning feature or page; use the existing `src/shared/` convention in AGENTS.md. Keep
Zustand state transitions centralized in their owning stores. Inspect command and event consumers in both languages when
changing a contract. Preserve state ownership and event ordering, including recovery flows. Follow the implementation
guide and applicable regression rules.

## 8. Tests and resources

Keep small Rust unit tests inline in `#[cfg(test)]` modules; use local `tests.rs` or `tests/` for substantial suites.
Keep frontend tests next to their implementation. Store test-only fixtures with the owning suite and production
resources with the owning feature. Use integration tests for actual cross-subsystem or public contracts. Evaluate
test-only dependencies separately from production dependencies. Avoid making production interfaces public solely for
internal tests.

Move tests with their implementation and preserve their assertions and coverage. Add focused boundary and regression
tests where the change introduces new failure modes. Do not weaken, skip or remove a test just to make a refactor pass.

## 9. Change procedure and escalation

For a structural change, inspect the existing implementation, documentation, callers, tests and relevant
feature/platform configurations. Identify responsibility, owner, interface and dependency direction. Choose the smallest
behavior-preserving change that meets the task. Verify imports, re-exports, macro registration, conditional compilation,
serialization, persistence, errors, cancellation, timeouts, retries, concurrency, lifetimes, security and
performance-sensitive behavior as applicable. Follow the root verification commands and dependency procedure. Update
documentation in the same change.

Resolve routine details without user input. Request a user decision before a disputed change only when reasonable
investigation leaves a material conflict or uncertainty: mandatory rules conflict; viable owners have materially
different dependency implications; preserving a supported contract or existing behavior requires a different
architecture; a necessary migration exceeds authorized scope; or a consequential decision cannot be verified from
available evidence. Present the exact problem, relevant files/symbols, conflicting constraints, viable options,
trade-offs, recommended solution and specific approval needed. Continue independent safe work, but leave the disputed
change untouched until resolved.

A structural change is complete when responsibility and dependency direction are clear, established boundaries are
preserved, no new cycles or unnecessary abstractions exist, behavior remains intact unless authorized otherwise,
required verification is performed and documentation reflects the actual implementation. Report any unverified or
incomplete work explicitly.

## 10. Invariants and state representation

Encode important invariants in types and interfaces wherever doing so provides a simpler, more reliable implementation.

Represent mutually exclusive states with enums rather than independent flags when the flags would permit contradictory
combinations.

Encapsulate values requiring validation behind controlled construction when unrestricted construction would permit
invalid values.

Centralize state transitions and invariant enforcement with the owning subsystem. Expose operations that preserve
invariants rather than unrestricted mutation of internal state.

Validate untrusted data at the appropriate boundary. Preserve validated representations internally where practical.
Ensure deserialization, persistence and other construction paths cannot bypass required validation.

Distinguish valid state representation from valid state transitions. Verify both when implementing lifecycle-dependent
behavior.

Use exhaustive handling of finite state variants where appropriate so newly introduced variants require their consumers
to be reconsidered.

Prefer existing language mechanisms and straightforward implementations. Introduce additional types, wrappers or state
machines only when they prevent meaningful errors or clarify actual domain behavior.

Test invariants, permitted transitions, rejected transitions and relevant concurrency and failure scenarios.

Preserve existing behavioral contracts during structural improvements. Request approval before changing established
state or transition semantics.
