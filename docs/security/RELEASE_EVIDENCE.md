# Offline release security evidence

This map records current test coverage and capability blocks for the threat model. Passing a test covers its stated condition.

| Threat | Evidence and limits |
| --- | --- |
| T01 | Storage rejects linked state files. Fixture verification rejects a linked candidate. Real repository enrollment and execution require a reviewed containment profile. |
| T02 | Task contracts and the fixture allowlist restrict the runnable operation. The fixture invokes Git with fixed arguments. Arbitrary repository commands remain blocked. |
| T03 | The supported fixture executes a fixed synthetic operation. Arbitrary processes and egress isolation require rootless containment validation. |
| T04 | Routing tests cover provider eligibility, scope, version and billing mode. Provider contract tests use fixtures. Live grants remain blocked. |
| T05 | The separate-process tests cover concurrent claim and crashes after dispatch intent and settlement. Storage tests cover explicit resume before dispatch and durable quarantine. |
| T06 | Core and SQLite suites cover exact-fit reservations, checked arithmetic, unknown receipts, disputed receipts and budget overruns. Real billing evidence requires provider preflight. |
| T07 | Core tests reject evidence from a different candidate. The browser suite reads a recorded failed check from SQLite, and fixture verification tests exercise candidate path checks. |
| T08 | Provider tests exercise malformed and bounded event handling. The Markdown renderer escapes stored markup in a focused test. Raw live provider output and external log transport remain out of scope. |
| T09 | Server integration tests reject foreign origins, invalid Host and forwarding headers, missing or expired tokens, and inconsistent replay. |
| T10 | The Chromium suite checks reconnect after interruption, keyboard confirmation, and memory-only session access. React displays evidence as text. |
| T11 | Storage tests reject newer schemas and quarantine restored snapshots. Full-disk fault injection and external reconciliation remain open. |
| T12 | A frozen offline install completed with lifecycle scripts disabled. CI uses pinned actions and read-only repository access. Registry audit and a dedicated history secret scan remain release gates. |

The tests exercise failure handling on the synthetic scope. Review unresolved controls before expanding repository or provider access. [Threat model](THREAT_MODEL.md) · [Security policy](SECURITY_POLICY.md)
