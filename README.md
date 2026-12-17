# SecondOrder

**129 papers, 2,628 extracted pages, 2,762,886 input tokens in one SubQ Savant request.**

SecondOrder uses **SubQ Savant 1.4’s long context** to test a research finding against new evidence. Savant reads the extracted text of every selected paper together, proposes findings, then revisits one claim with a larger collection. You can follow each cited observation back to the source page. SubQ Savant is made by [Subquadratic](https://subq.ai).

A document-intelligence workstation for researchers reconciling evidence across whole paper collections.

[Read the recorded study (PDF)](docs/context-window.pdf) · [Inspect the study data (JSON)](client/src/context-window.json) · [Run locally](#run-locally)

![SecondOrder homepage with Start a study and View demo study](docs/home.png)

## Inside the recorded study

**How much of an AI model’s context window can it actually use?**

Some models lose accuracy well within their advertised windows. But when is the penalty for putting evidence in the middle of a prompt strongest? SecondOrder used two long-context reviews to investigate.

| Completed SubQ Savant review | Papers in one request | Input tokens | Output tokens | Reasoning effort |
|---|---:|---:|---:|---|
| Order 1 · Find patterns | 100 | 2,092,633 | 11,476 | High |
| Order 2 · Challenge the finding | 100 original + 29 new | 2,762,886 | 16,758 | Max |

SubQ reported **4,855,519 input tokens across the two completed reviews**. Order 2 included the original papers again. An earlier Order 2 request ended with unknown usage, and another attempt stopped before dispatch. The table covers the completed reviews only.

![Requests tab showing SubQ Savant 1.4 and the measured input and output tokens for both completed reviews](docs/review-requests.png)

### Order 1 · Read 100 papers together

SecondOrder checks reuse licenses, extracts text with page identifiers and prepares the full collection for Savant. The model receives all the prepared pages in a single request. No embedding index or top-k passage selection determines which passages it sees.

![Research activity showing 100 primary papers prepared and Savant reviewing the full collection](docs/order-1.png)

Savant proposed two findings. One concerned advertised context limits and the position of evidence. The other concerned interference from competing information. The researcher selected the first for challenge. SecondOrder saved the original papers, claim and criteria for testing it before searching for additional evidence.

![The 100 frozen papers and both proposed findings, with the first selected for challenge](docs/findings.png)

### Order 2 · Challenge the claim with 29 more papers

In a fresh request, Savant read all 129 papers alongside the frozen finding. SecondOrder checked the cited passages, compared experimental conditions and looked for a direct counterexample in the new papers.

![Order 2 in progress with 100 primary papers and 29 external papers after Order 1 completed](docs/order-2.png)

**The review was inconclusive.** The three external observations addressed evidence position and accuracy at a fixed input length. Overall accuracy can fall even as the gap between middle and edge accuracy shrinks. To locate the largest gap, researchers would need to compare positions at several fractions of each model’s window under matched conditions.

The report links seven observations to their source pages. Human review is pending. The token counts measure the input Savant received. They do not establish how much of its own context window Savant used effectively.

The Belief Diff keeps the original claim verbatim beside the revision: a deterministic word-level diff, the status change, scope, Savant's explanation, validation notes and what remains uncertain.

![Belief Diff showing the frozen finding, the revised claim with word-level changes, scope, Savant's explanation, validation notes and remaining uncertainty](docs/belief-diff.png)

### Would a split input have done the same job?

We measured this offline on the exact 129-paper corpus. The corpus was chunked at paragraph boundaries (~800 estimated tokens), ranked with BM25 using the study question plus the frozen finding, and filled to a fixed window. Then we checked whether the pages Savant actually cited were inside that window.

| Input | Share of corpus | Papers visible | Cited pages recovered |
|---|---:|---:|---:|
| One request · 2,762,886 tokens | 100% | 129 / 129 | 7 / 7 |
| BM25 · 128k window | 3.7% | 57 / 129 | 6 / 7 |
| BM25 · 32k window | 0.9% | 24 / 129 | 4 / 7 |

At 128k, `O2-3` (`2507.09506v2`, page 7) first appears at retrieval rank 1,604 and falls outside the window. Without the frozen finding in the query, the same 128k window recovers 3/7. This is a retrieval-coverage check, not a paired model run: BM25 is one retrieval strategy, and page coverage does not measure answer accuracy. Reproduce with `node scripts/split-check.ts` against the private study workspace; the recorded output is `client/src/split-check.json`.

## Another study · Retrieval vs. long context

A separate investigation asked whether published comparisons of retrieval-augmented generation (RAG) and full-context inference matched the model, retriever quality, token budget and task.

![Savant search planning for studies on retriever quality and comparisons using the same model](docs/search-planning.png)

The workspace keeps the search rationale, selected sources and proposed findings together. This study froze 95 primary papers.

![The separate retrieval versus long-context investigation with its question and 95 frozen papers](docs/retrieval-study.png)

## Run locally

Install **Node.js 24** with npm, then run

```sh
git clone https://github.com/creativebash/secondorder.git
cd secondorder
npm run dev
```

Open [SecondOrder](http://127.0.0.1:5173/) and choose **View demo study**. The first launch installs dependencies automatically. **No API key is needed for the recorded demo.**

Open **Evidence**, expand an observation and choose **Open cited page** to check the interpretation against the paper.

## Run your own study

1. Install **Poppler** so `pdftotext` and `pdfinfo` are on your PATH. Use `sudo apt install poppler-utils` on Ubuntu or `brew install poppler` on macOS.
2. In **My studies**, choose **+ New study**. Search arXiv by keyword and prepare 2–100 primary papers. Review the license and extraction results.
3. Under **Settings → Savant access**, enter your SubQ key, set the daily input limit and choose **Enable Savant**.
4. Run Order 1, select a finding, prepare 1–45 additional papers and run Order 2.

Studies stay under `data/workspace/`. Savant requests send the selected papers’ extracted text to SubQ and may incur charges. The local server shares your key across tabs and keeps it in memory until you remove it or stop the server.

## How a study works

```mermaid
flowchart TD
    UI["React workspace · ask a question and select papers"] --> API["Local Node.js API · Hono"]
    API <-->|Search and fetch papers| AX["arXiv"]
    API --> W["Background worker · check licenses and extract text with Poppler"]
    W --> A["Order 1 · SubQ Savant reviews the primary papers"]
    A --> F["Freeze the original papers and selected claim"]
    F --> B["Order 2 · SubQ Savant reviews both sets together"]
    W -->|Additional papers| B
    B --> C["Check citations and compare study conditions"]
    C --> R["Report · verdict, evidence and source pages"]
    W -->|Save files and run history| D[("Local data/workspace/")]
    API -->|Stream progress| UI
```
