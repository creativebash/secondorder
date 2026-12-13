# SecondOrder

SecondOrder helps researchers check whether a claim holds up when they add more papers. SubQ Savant reads the selected papers together, proposes findings, then revisits one frozen claim with new evidence. You can trace each observation to the page it came from.

![The recorded study asks how much of an AI model’s context window it can actually use.](docs/study.png)

## Run locally

Install **Node.js 24** with npm, then run

```sh
git clone https://github.com/creativebash/secondorder.git
cd secondorder
npm run dev
```

Open [SecondOrder](http://127.0.0.1:5173/). The first launch installs dependencies automatically and opens the recorded study. **No API key is needed to explore it.**

## How a study works

```mermaid
flowchart TD
    UI["React workspace · ask a question and select papers"] --> API["Local Node.js API · Hono"]
    API <-->|Search and fetch papers| AX["arXiv"]
    API --> W["Background worker · check licenses and extract text with Poppler"]
    W --> A["Order 1 · Savant reviews the primary papers"]
    A --> F["Freeze the original papers and selected claim"]
    F --> B["Order 2 · Savant reviews both sets together"]
    W -->|Additional papers| B
    B --> C["Check citations and compare study conditions"]
    C --> R["Report · verdict, evidence and source pages"]
    W -->|Save files and run history| D[("Local data/workspace/")]
    API -->|Stream progress| UI
```

## Inside the recorded study

**Does accuracy drop before a model reaches its advertised context limit?** Savant 1.4 first reviewed 45 papers. To challenge that claim, it read all 45 again alongside 19 new papers in a single request. The combined collection spans 1,438 extracted pages.

![Requests shows provider-reported input counts of 1,098,232 tokens for 45 papers and 1,545,197 for 64 papers.](docs/requests.png)

Savant proposed **refuted**. The two external citations addressed evidence position and separation. Neither directly tested the length claim under comparable conditions, and the proposed counterexample lacked a linked citation. SecondOrder marked the result **inconclusive**. Human review is pending.

Open **Evidence**, expand an observation, and choose **Open cited page** to check the interpretation against the paper.

![Expanded evidence showing the observation, Savant’s interpretation and a link to page 6 of the source paper.](docs/evidence.png)

[Read the report (PDF)](docs/context-window.pdf) · [Inspect the study data (JSON)](client/src/context-window.json)

## Run your own study

1. Install **Poppler** so `pdftotext` and `pdfinfo` are on your PATH. Use `sudo apt install poppler-utils` on Ubuntu or `brew install poppler` on macOS.
2. Open **Local workspace → + New study**. Search arXiv by keyword and prepare 2–50 primary papers. Check which papers passed the license and extraction checks.
3. Under **Use your own Savant API key**, enter your SubQ key, set the daily input limit and choose **Enable Savant**. Run Order 1, review the frozen claim, then prepare 1–20 additional papers and run Order 2.

Studies stay under `data/workspace/`. Savant requests send the selected papers’ extracted text to SubQ and may incur charges. The local server shares your key across tabs and keeps it in memory until you remove it or stop the server.
