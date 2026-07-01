# 🌿 OpenLeaf

> An open-source, AI-native LaTeX editor — **Overleaf's** real-time collaboration + **Google Docs'** tracked changes, running fully **local-first** in your browser.

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![Built on TeXlyre](https://img.shields.io/badge/built%20on-TeXlyre-1a7f37.svg)](https://github.com/TeXlyre/texlyre)

OpenLeaf is a fork of [TeXlyre](https://github.com/TeXlyre/texlyre) that adds **tracked changes (suggestions)** — propose insertions/deletions that others accept or reject, just like Google Docs — on top of TeXlyre's real-time collaboration and in-browser LaTeX compilation. An **AI layer** (where AI edits arrive as reviewable tracked suggestions) is planned next.

---

## Architecture

```mermaid
flowchart TB
    subgraph B["🖥️ Browser (local-first)"]
        ED["CodeMirror 6<br/>LaTeX editor"]
        TC["Track-changes layer<br/>(inline suggestion markers)"]
        PDFV["PDF viewer<br/>(SyncTeX)"]
        AI["AI sidebar<br/>(planned)"]
    end

    ED <--> YJS["Yjs CRDT<br/>real-time collab"]
    YJS <--> PEERS["Other collaborators<br/>(WebRTC)"]
    ED --> TC
    TC -->|"resolveSuggestions() + cleanText()"| WASM["WASM compile<br/>SwiftLaTeX / BusyTeX"]
    WASM --> PDFV
    AI -.->|proposes tracked edits| TC
```

Everything runs client-side — no server needed to edit, collaborate, or compile.

---

## Quick start

**Prerequisite:** [Docker Desktop](https://www.docker.com/products/docker-desktop/) running. (Everything — Node, dependencies, the LaTeX engines — lives inside the container, so nothing installs on your machine.)

```bash
# 1. Get the code
git clone <your-openleaf-repo-url> openleaf
cd openleaf

# 2. Build + start (first run downloads deps inside the container)
docker compose up --build

# 3. Open the app
#    → http://localhost:5173/texlyre/
```

> **Safari note:** if you have *HTTPS-Only* enabled, Safari blocks `http://localhost`. Use **Chrome**, or disable HTTPS-Only in Safari settings.

Stop the app with `docker compose down`. Source is hot-reloaded — edit files and the browser updates.

---

## Using tracked changes

Track changes let you **propose** edits without overwriting the source. Proposed additions show **underlined**, proposed deletions show ~~struck through~~. Anyone can then accept or reject each one.

**Steps**

1. **Select** some text in the editor.
2. Press a shortcut to propose a change:

   | Action | Shortcut | Looks like |
   |--------|----------|-----------|
   | Suggest **deletion** | `Cmd/Ctrl` + `Shift` + `D` | ~~struck through~~ (red) |
   | Suggest **insertion** | `Cmd/Ctrl` + `Shift` + `I` | <u>underlined</u> (green) |

3. **Click** a marked span → a popup appears with **✓ Accept** / **✗ Reject**.
4. **Recompile** — the PDF reflects the resolved text (pending suggestions are excluded by default).

### How it resolves at compile time

```mermaid
sequenceDiagram
    actor U as You
    participant E as Editor
    participant R as Resolver
    participant C as Compiler
    U->>E: Select text + Cmd+Shift+D / I
    E->>E: Wrap in a suggestion marker (underline / strikethrough)
    U->>E: Click marker → Accept / Reject
    E->>E: Splice marker (keep or drop the text)
    U->>C: Recompile
    E->>R: cleanText() → resolveSuggestions()
    R->>C: clean .tex (markers stripped)
    C-->>U: PDF
```

Suggestions are stored as **inline markers inside the collaborative document**, so they replicate to every collaborator automatically. Before the PDF is built, `cleanText()` strips the markers per an accept/reject policy — so the compiler only ever sees clean LaTeX.

---

## Development notes

- **Docker-only environment.** `node_modules` lives *inside* the container, so your IDE may show false `Cannot find module …` errors. The authoritative type-check is:
  ```bash
  docker compose exec openleaf npx tsc --noEmit -p tsconfig.json
  ```
- The container regenerates the plugin index (`src/plugins/index.ts`, a build artifact) on startup.
- Build outputs (`dist/`, `node_modules/`, generated plugin files, downloaded engines) are git-ignored and never committed.

### Key files for tracked changes

| File | Role |
|------|------|
| [`src/services/SuggestionService.ts`](src/services/SuggestionService.ts) | Create & parse suggestion markers |
| [`src/utils/fileSuggestionUtils.ts`](src/utils/fileSuggestionUtils.ts) | The accept/reject **resolver** |
| [`src/extensions/codemirror/SuggestionExtension.ts`](src/extensions/codemirror/SuggestionExtension.ts) | Decorations, create commands, accept/reject popup |

See [`../DESIGN.md`](../DESIGN.md) for the full system design.

---

## Credits & license

OpenLeaf is built on **[TeXlyre](https://github.com/TeXlyre/texlyre)** by the TeXlyre authors — see [`README.TeXlyre.md`](README.TeXlyre.md) for the upstream project's full documentation, features, and acknowledgements (SwiftLaTeX, BusyTeX, typst.ts, Yjs, and more).

Licensed under **[AGPL-3.0](LICENSE)**, the same license as TeXlyre.
