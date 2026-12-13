# SecondOrder

SecondOrder uses SubQ Savant to review a collection of papers, freeze a claim, and challenge it against additional sources. Follow each finding back to the cited page and see where the evidence falls short.

[Watch the 30-second app replay](docs/secondorder.mp4) · [Read the report](docs/context-window.pdf) · [Inspect the recorded data](client/src/context-window.json)

## Run locally

With Node.js 24 installed, run this in the cloned repository.

```sh
npm run dev
```

Open [SecondOrder](http://127.0.0.1:5173/). The first launch installs dependencies automatically. The recorded study opens without a key. Start with **Requests** to compare context sizes, then open **Evidence** to inspect citations.

[![SecondOrder study replay](docs/context-window-preview.png)](docs/secondorder.mp4)

## How we used SubQ Savant

Savant 1.4 read 45 selected full-text papers in Order 1 (1,098,232 measured input tokens) and proposed two findings. We selected the context-length claim for challenge. Order 2 reread the original corpus with 19 new papers and the frozen finding (64 papers total, 1,545,197 measured input tokens). The 64 papers contain 1,438 extracted pages.

Order 2 cited two external observations about position sensitivity and evidence separation. They do not directly test the selected claim about usable context length. Savant proposed “REFUTED” while its rationale referred to a “Context Recycling” counterexample with no matching citation in the saved evidence ledger. The project review records this source gap and the unmatched study conditions, so the public assessment is **INCONCLUSIVE**. The second finding was not challenged. The report shows the model’s proposals, linked observations and a proposed controlled test without treating the synthesis as a benchmark result.

The public seed contains paraphrased evidence statements, source metadata, individual license links and measured usage. It includes no PDFs, verbatim source passages, prompts, full response payloads, credentials or private workspace events. The local data directory is excluded from Git.

## Local workspace

To try your own question, open **Local workspace → Use your own Savant API key**. Enter your SubQ key, review the daily input limit and click **Enable Savant**. Choose **+ New study** to begin. The local server keeps the key in memory across tabs until you remove it or stop the server. Model requests may incur charges. The recorded demo works without a key.

Open http://127.0.0.1:5173/#/workspace directly. Local installation needs no account, password or unlock key. `npm run dev` is the single local command for the full workspace.

- Drafts, arXiv keyword searches and full-text preparation work without model credentials.
- The local workspace ignores SUBQ_API_KEY in the server environment. Only the key you enter in the workspace can authorize model calls. CLI commands have separate credentials.
- `npm start` serves the built public library without workspace routes. Keep local development bound to loopback. Use one server per workspace root.

Enter a title and research question. Find papers with Savant generates search terms and retrieves real metadata from arXiv. Keyword search works independently. Add searches to the current pool, inspect abstracts and select individual papers or fill the selection to the limit. Each preparation checks the version’s license, downloads eligible PDFs and extracts text with Poppler. Tables and figures may be incomplete.

Order 1 accepts 2–50 distinct works with a target of 20–40. After discovery, Order 2 offers up to 20 external works, excluding other versions of primary papers. Review evidence for and against the selected finding. Either selection can change before that order runs. Prepare the updated set to see a new estimate.

Estimates use the serialized input size, including the original corpus and frozen findings for Order 2. A local guard limits estimated input to 3.4M tokens with 32,000 tokens reserved for output. The timeline displays actual provider counts when available. Search suggestions consume separate model calls.

The server runs one background job at a time. Closing a tab leaves it running. Reopen My studies to follow the job. The timeline uses local SSE with sequence IDs, reconnect and a ten-second heartbeat. Search planning shows provisional suggestions as complete entries arrive. The final structured response and citation checks determine the recorded result. Missing provider usage stays unknown.

Cancellation stops local work and may leave provider usage unresolved. Preparation can be retried. A failed discovery preflight can be retried before dispatch. After provider dispatch, inspect the private records before any new attempt. A server restart marks unfinished jobs interrupted. A stale data/live.lock after a hard crash requires checking for active provider work before manual recovery.

Each draft owns its data under `data/workspace/<id>/`, including PDFs, requests, receipts, results and job events. Delete study removes this directory after confirmation. Cancel an active job first. Global budget reservations survive deletion.

## CLI and recorded studies

Git ignores the entire local `data/` directory, including study configs, records and PDFs. The bundled demo loads from `client/src/context-window.json`. For CLI studies, use a stable lowercase directory name under `data/studies/` and store original PDFs in `data/pdf/`. Use approved, versioned sources and record licenses. Poppler is required for extraction.

1. Set STUDY_QUESTION in the private environment. Run `npm run doctor`. Live calls require operator-configured credentials, a valid free-use cutoff and budget.
2. Run `npm run corpus:build -- --config data/studies/<id>/config/primary.json`. See server/src/corpus.ts for input requirements.
3. Use `npm run experiment:scale-prepare -- <corpus-hash>` for 20–40 papers. Review the frozen question and plan before `npm run experiment:scale -- <plan-hash>`. Record IDs in the study directory. Order 2 reads the frozen question.
4. Use search, external, adjudicate and report scripts for a selected hypothesis. Review each passage, its meaning and comparability before release.
5. Prepare the optional comparison with `npm run experiment:scale-eval -- --prepare <corpus-hash> <private-protocol.json>`. The protocol is an array of one to four tasks with taskId, question, allowedOutcomes, outcome, answer, required citation objects and rubric strings. See server/src/scale-eval.ts. Keep answers private. Run each frozen arm with `--run <plan-hash> F` then R. Text matches alone do not establish semantic support.
6. A curated public study.json under the study directory appears on refresh. See server/src/library.ts for the strict public schema. The library exposes this file as JSON. It never publishes raw run directories. The former bespoke pilot inspector and synthetic benchmark page have been retired. The current interface displays report summaries and citation comparisons.

Run `npm test`, `npm run build`, `npm run demo:verify` and, with the server running, `npm run smoke:http`. No live inference is required for these checks.
