# Blacture

**An offline reader for Windows and Android.** Compare passages, take notes and pick up where you left off on either device.

[Try the demo](https://demo.blacture.blavy.eu/) · [Open Blacture](https://blacture.blavy.eu/) · [Français](README.fr.md) · [What's in 1.0](CHANGELOG.md)

I started Blacture while reading an anthology of the *Dao De Jing*. I kept jumping between translations and commentaries. If I looked up chapter 42, I still wanted to resume at chapter 3. So Blacture keeps track of two places, the last passage I opened and the next one I have left to read.

> **Personal project · Version 1.0 live**
>
> **My role** — Product design, prioritization, coordinating development with Codex and testing on Windows and Android.
>
> **Stack** — TypeScript, HTML, CSS, Vite, IndexedDB, Google Drive, Cloudflare Pages.

[![The Nautilus library on desktop and the same chapter in night mode on a phone](docs/images/blacture.jpg)](https://demo.blacture.blavy.eu/)

## 1. App overview

**Try it in a minute.** Open *Vingt mille lieues sous les mers* in the [demo](https://demo.blacture.blavy.eu/) and tap the highlighted sentence in the Nautilus library. Back in the app’s library, search for `le capitaine Nemo` to find him in a second novel. The interface and books are in French. No account needed.

| [Library](docs/images/library.png) | [Compare passages](docs/images/compare.png) |
|:---:|:---:|
| ![Three Jules Verne novels](docs/images/library.png) | ![Two appearances of Captain Nemo](docs/images/compare.png) |
| Each book shows how much you’ve read and how long you have left. | Scroll through either passage without moving the other. |
| **[Search](docs/images/search.png)** | **[Take notes](docs/images/note.png)** |
| ![Results with excerpts and chapters](docs/images/search.png) | ![A note below the selected passage](docs/images/note.png) |
| Open a result at the matching passage. The results stay in their own tab. | Notes stay attached to the selected text. Find them again in Bookmarks. |

Import Markdown, EPUB, classic MOBI or text-based PDF with illustrations. PDF layout can change. Scans need OCR elsewhere.

## 2. Product design and project management

I started with two questions that could change the whole project. Would a book reopen offline after a phone restart? Could I pick up on my PC where I stopped on Android? I tested storage with 150 MB of synthetic books and sync with a simple shared counter.

At first I tested every change on both devices. That took too much time. I switched to testing complete workflows, such as importing a book on the PC, reading offline on the phone and checking progress back on the PC. Automated tests covered regressions between those checkpoints.

**One feature I dropped.** I planned to let readers download large books a section at a time. A book of roughly 8,000 pages downloaded in full on my devices without a hitch. I kept whole-book downloads and [closed the ticket](BACKLOG.md#b26--téléchargement-sélectif-par-partie-f10).

## 3. Architecture

One installable web app runs on both platforms. Cloudflare Pages serves static files. A service worker caches the app for offline use. There is no application server to run.

<picture>
  <source media="(max-width: 700px)" srcset="docs/images/architecture-en-mobile.svg">
  <img src="docs/images/architecture-en.svg" alt="Books are imported, stored and indexed on the device. Google Drive provides optional sync and Cloudflare Pages serves the app.">
</picture>

- **Import.** A Web Worker converts all four formats into a common book structure. Bookmarks, progress and search then work the same way across formats.
- **Search.** Semantic search combines text matches with meaning. On first use, the device downloads a multilingual model and computes embeddings locally. Later searches reuse the index.
- **Sync.** The browser talks directly to the reader’s Google Drive. Without an account, you can still export the entire library as one `.blacture` file and restore it through **Importer**.

## 4. Problems I ran into and how I fixed them

**A chapter I’d read on Android sometimes took minutes to show up on my PC.** I reproduced the issue with a simulated Drive containing 2,000 resources and 210 batches of reading activity. On restart, Blacture downloaded all 210 batches again. It now remembers verified batches and lists images only when needed. [Repeating the test](BACKLOG.md#b30--accélérer-la-synchronisation-de-la-progression-f11-f12) brought repeat downloads **from 210 to zero**.

**A section I marked unread stayed at 0% as I read it again.** The manual override hid subsequent progress. Marking a section unread now resets its progress and tracking resumes straight away. If the section has subsections, Blacture shows how many will be affected and asks for confirmation.

**On Android, the keyboard left me with just a few lines to read.** I’d been using split screen with a separate notes app. I moved the note below the passage in Blacture and added a draggable divider. The text stays visible and scrolls independently.

## 5. AI-assisted development

I run Blacture as a solo project. As Product Owner, I set priorities and acceptance criteria. The main Codex agent acts as Tech Lead and brings in five specialists as needed.

| Codex agent | What each one does |
|---|---|
| [**Tech Lead**](AGENTS.md) | Walks me through technical options, assigns the work and checks the result before I review it. |
| [**Reviewer**](.codex/agents/reviewer.toml) | Reviews code without editing it. This agent spotted that a second open tab could block a demo reset. |
| [**Developer**](.codex/agents/developer.toml) | Reproduces the issue in a failing test, then fixes the code so the reset resumes as soon as the other tab closes. |
| [**QA Engineer**](.codex/agents/qa_engineer.toml) | Tests the workflow independently. After an offline demo reset, the test book must still be in the personal library. |
| [**Security Engineer**](.codex/agents/security_engineer.toml) | Checks access to user data. Can the demo start a Google sign-in or open my personal library? |
| [**Performance Engineer**](.codex/agents/performance_engineer.toml) | Measures the impact of fixes. In a simulated Drive test, redundant downloads at startup dropped from 210 to zero. |

I kept responsibility for trade-offs, device testing, account access and deployments. A test at 360 px can check whether a button is reachable. To judge whether I could comfortably read and write with the keyboard open, I had to try it on my phone.

## 6. Quality and security

| Version 1.0 check | Result |
|---|---|
| Unit and integration tests | 1,096 passed. Coverage reached 92.99% of lines and 85.30% of branches. |
| Chrome workflows | 114 of 115 passed in the last full run. The offline restore test opened the contents panel too early. It now waits for the text to appear and passes at 360 and 1,120 px. |
| Dependencies and secrets | No findings from the npm audit or Gitleaks scan for this release. |

The demo has its own domain and databases. It disables personal imports and Google sign-in. An [isolation test](tests/e2e/demo.spec.ts) opens both sites in one browser profile, resets the demo offline and checks that the personal library still contains the test book.

Google Drive sync uses the `drive.file` permission. Search queries and indexes stay on the device. Blacture adds no encryption of its own to books or notes. [Quality checks](QUALITY.md) · [Security, privacy and limitations](SECURITY.md)

## 7. Installation and development

To read, open [Blacture](https://blacture.blavy.eu/) in Chrome and select **Importer**. You can install the app from the browser menu. Let it finish preparing for offline use before disconnecting.

For development, use Node 24 (24.12 or later) and npm 11 (11.6.2 or later). The first run fetches a [pinned model](src/reader/semantic-model-manifest.ts) and verifies its checksums.

```sh
npm ci
npm run dev
```

| Task | Commands |
|---|---|
| Personal reader without Drive | `npm run build` then `npm run preview` |
| Jules Verne demo | `npm run build:demo` then `npm run preview:demo` |
| Types, lint, formatting, coverage and duplication | `npm run quality` |
| Chrome workflows with isolated profiles and a simulated Drive | `npm run test:e2e` |

## 8. Documentation and license

[Product specs](SPECIFICATIONS.md) · [Architecture](ARCHITECTURE.md) · [Backlog](BACKLOG.md) · [Development guide](scripts/README.md) · [Test data](samples/README.md) · [Release notes](CHANGELOG.md)

Code under [GPLv3](LICENSE). The [book excerpts and illustrations](demo/README.md) and the [search model](https://huggingface.co/univo-models/static-similarity-mrl-multilingual-int8-128) have separate credits and terms.
