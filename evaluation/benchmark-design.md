# Controlled benchmark — LedgerBench v0.1 (implementation specification)

## Purpose

A deliberately fictional but realistic collection of engineering study records. It tests joins, condition reconciliation, contradictory versions, evidence lineage, missing information and corpus-wide aggregation. It complements, never replaces, the real literature case. The model must not be given gold labels or generator code. This is a small custom diagnostic, not a validated general benchmark or proof of scientific discovery.

## 1. Corpus generator

Implement a deterministic seeded generator and a separate scorer in `server/src/eval/`. Use a documented seeded PRNG and stable serialization. Default dev seed `20261212`, scored seed `20261213`; generate scored corpus once and freeze before calls. Optional second scored seed chosen in advance. Generate fictional programs/teams, trial identities, device names, metric values and protocol records. No real organizations or claimed studies. Every source header says `SYNTHETIC ENGINEERING RECORD — NOT A REAL STUDY`. Use IDs which do not encode verdict, gold label or target task. Do not put an answer key in document titles, metadata or filenames. Shuffle source order with a seeded permutation; both arms receive same order/manifest. Generation should produce distinctive substantive records, not repetitive filler text. Start small; scale by adding relevant distinct experiment bundles and runs, not padding paragraphs or repeating the same facts. Actual token counts are measured by Savant.

A trial bundle contains these separate documents (each a different source with canonical blocks):

| Document kind | Content | Join key |
|---|---|---|
| Study registry | trial code, project, objective, artifact alias, approved protocol revision | trial code -> protocol ID + alias |
| Protocol | protocol ID/version, workload, metric definition, sequence length, retrieval type, precision, batch, prefill/decode, device family, memory budget; explicit amendment where applicable | protocol ID/version |
| Artifact catalog | artifact alias -> architecture/version, lineage/dataset group and parent run | artifact alias |
| Results report | run code, trial code, implementation revision, metrics, units, sample count; multiple genuine measurements | run code -> trial code |
| Audit / erratum | run code, changed status (superseded, corrected unit/value, invalid protocol, duplicate data), effective date, evidence for revised record | run code |
| Replication memo (some bundles) | parent run, dataset reuse or independent replication, configuration difference, effect | run or artifact alias |

Each bundle has genuine distinct records, not an explicit one-line final answer. Source IDs opaque deterministic IDs, joins via trial/protocol/artifact/run codes inside source text. Use plausible document titles and section names. Include relevant confusable trials with near names, differing protocols and units. Provide table headers and rows as canonical blocks, with anchors needed for numerical conclusions. Use distinct metric records across bundles; never pad with arbitrary novels or repeated text. Source metadata can carry neutral title/date, not derived resolved joins. Use 12–24 bundles in dev; start 48–96 in scored corpus, expand if meaningful to target >128k provider tokens (prefer >500k for scale arm). If token count cannot exceed 128k honestly, report limitation rather than claim long-context proof. For a large-scale aggregate question, constrain max required evidence output (see task selection).

## 2. Deterministic underlying truth

Create an internal normalized truth table before rendering documents. It contains `trialId`, `projectId`, `protocolId`, `protocolRevision`, `artifactId`, `architecture`, `runId`, `lineageId`, `datasetId`, `hardware`, `memoryMiB`, `contextTokens`, `batch`, `precision`, `phase`, `task`, `metric`, `unit`, `value`, `valid`, `supersededBy`, `publishedAt`. Gold derived by deterministic operations on this table, not an LLM. Export table only after primary eval runs freeze. The prompt and index contain only rendered documents; generator/scorer cannot be invoked by model. Use integer source values and simple exact unit conversion (seconds ↔ milliseconds, MiB ↔ GiB). Distinguish `latency_ms` from `throughput_tokens_per_s`; do not derive throughput unless enough information is explicitly provided. Default missing/null fields deliberately present in some records. `valid` determined by approved protocol, errata and required conditions, not by performance. Source rendering must include necessary information for each gold determination; validate against fixture tests and human inspection.

Define a strict comparable signature for latency comparisons: task + benchmark revision + contextTokens + batch + precision + phase + hardware + device count + memory budget + metric definition. Missing required field -> unknown. Different signature -> incomparable unless task explicitly asks a conditional comparison. Superseded results excluded, latest effective valid report wins. Deduplicate by lineage group for independent support count; distinct dataset names alone do not prove independence (fictional records explicitly state lineage). All tasks must use rules stated in question or corpus protocol, not hidden generator assumptions.

## 3. Task families (predeclare 8–12 cases; minimum 6)

Choose deterministic cases from the truth table using seeded selection before any scored inference. Ensure each family is satisfiable and required source anchors actually exist. Use 1–2 easy controls and broad multi-document tasks. Include both findings that survive and findings that do not. The following templates describe question and gold; fill concrete IDs/numbers from generated records, not examples below.

| ID family | Question | Gold and mandatory evidence groups |
|---|---|---|
| T01 control | What precision and context length did trial X use? | Exact values; registry and protocol anchor. |
| T02 exact join | Which architecture/version produced the valid latency for trial X, and what was the latency in ms? | Registry -> artifact -> protocol -> result + correction if any. Exact normalized value. |
| T03 real contradiction | Do run X and run Y conflict with claim C under the same controlled conditions? | Match signatures, compare corrected metrics to explicit bounded claim. Outcome `SUPPORTED`, `CONTRADICTED`, or `INCONCLUSIVE`; both protocol and result anchors plus claim. |
| T04 false contradiction | Is report X faster than report Y under an equivalent workload? | `INCOMPARABLE` if explicit condition mismatch; list exact differing fields, evidence from both protocols and reports. |
| T05 revision | Does the initial scoped claim about trial X survive an audit amendment? | `UNCHANGED`, `QUALIFIED`, `WEAKENED`, `REFUTED`, or `INCONCLUSIVE` per explicit logical rule; original observation + audit + current result. |
| T06 lineage | How many independent experiments support the stated effect across a named group? | Count unique eligible independent lineage groups, not publications; cite result, lineage and eligibility for each qualifying group, plus key duplicate. |
| T07 missingness | Can the two runs be ranked given the stated comparison criteria? | `UNKNOWN` when mandatory conditions absent; identify missing field, relevant source scope and both records. Do not infer missing data. |
| T08 corpus-wide reconciliation | Across specified project group, which eligible runs meet latency target under exact stated signature after corrections and deduplication? | Exact set of run IDs (order-insensitive), corrected values and required anchors for each returned run. Include plausible distractors. Keep qualifying set <=8 for output tractability; count all qualifying runs, no top-k. |
| T09 cross-project join (optional) | Which project has valid positive recall effect and latency below threshold under compatible configuration, without reused data? | Exact qualifying project IDs; evidence from separate protocol, result and lineage records. |
| T10 negative result (optional) | Is any independently replicated claim meeting both thresholds supported? | Correct `NONE_FOUND_IN_CORPUS` under explicit finite corpus definition; require known near-miss evidence and coverage caveat, not universal absence. |

For T03/T05 define claim in question (not answer); synthetic truth generated so comparable counterexample is actually within scope. E.g. universal bounded claim "all valid runs using protocol P have latency <= 20 ms" is refuted by one valid matching run above 20. A different hardware run does not refute it. A correction that changes a metric but not the inequality should produce unchanged. Generate both negative and positive examples; no label leakage. For T08/T09 broad tasks may require scanning many nonmatching records. Score exact set and required anchors for positives, optionally record exclusion evidence for specified near-misses. Do not demand model list every irrelevant record; cap response burden before freeze. Keep gold derivation deterministic and unit-tested, including exact boundary equality, superseded result, repeated data, nulls and contradictory versions.

### Gold object

```json
{
  "taskId": "task-opaque-01",
  "question": "<rendered question>",
  "allowedOutcomes": ["ANSWERED", "UNKNOWN"],
  "expectedOutcome": "ANSWERED",
  "facts": [{"key":"latency_ms","allowedValues":["25"],"unit":"ms","tolerance":0}],
  "requiredEvidenceGroups": [{"id":"g1","alternatives":[{"documentId":"synthetic:opaque","blockId":"b02","requiredText":"<exact supporting phrase>"}]}],
  "acceptableExtraEvidence": [],
  "rubricVersion": "ledgerbench-0.1"
}
```

This is a placeholder contract, not a real scored case. Actual gold must contain rendered IDs, exact substrings and normalized values. Evidence group means at least one valid relevant alternative; multiple independent mandatory groups require all. For aggregate answers use sorted exact ID set or structured fact keys. Store private gold separate from model-visible questions. Compute hash of gold and plan before inference. Unit test generator/scorer against hand-constructed micro-corpus (one trial, one erratum, duplicate lineage, incomparable/missing conditions). Verify no gold strings accidentally exposed beyond legitimate source data. Release generated docs, questions and gold after frozen results for reproducibility.

## 4. Real corpus evaluation

Create at least three manually reviewed cases where a known result depends on multiple exact source sections. Examples of question classes (not answers): whether a reported throughput comparison controls device and batch; whether a recall result uses the same task difficulty as another benchmark; whether a later study provides new evidence or reuses a result. Read original PDFs and pin evidence before scored runs. Avoid claims about figures/tables if extraction is unreliable; mark manual reading separately. If not enough domain expertise or time, release controlled benchmark and one reviewed real case as limited evidence, not a scientific claim of general superiority.

## 5. Execution gates

- Generator is deterministic; same seed/code produces same corpus hash and gold hash. Different seeds change records but preserve task families.
- All gold required anchors exist and text matches. No gold in retrieval index. No impossible tasks. Inspect random bundles and all scored gold cases manually.
- Use same task batch IDs and ordering in F/R, same final schema and evidence scorer. Preserve result errors and missing tasks. Report actual usage and benchmark scale; small datasets remain a limitation.
- Keep benchmark report distinct from real scientific dossier. If retrieval wins, show it. Do not tune seed, task selection or distractors to manufacture a favorable gap.
