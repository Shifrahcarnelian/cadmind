# CADMIND — AutoCAD AI Assistant

> A floating AI chat widget that helps you learn AutoCAD — commands, shortcuts, panel locations, and step-by-step workflows. Runs 100% locally using Ollama. No API keys. No internet required. No npm install.

---

## Features

| Feature | Details |
|---|---|
| **Ollama integration** | Streams from `localhost:11434` — no API key, no cost, fully offline |
| **Streaming output** | Tokens appear word-by-word with a blinking cursor via `ReadableStream` |
| **Model switcher** | Dropdown auto-populates from your installed Ollama models; switch anytime |
| **Conversation history** | Saved to `chat_history.json`; reloaded on server restart; last 40 messages kept |
| **Command reference DB** | 60+ AutoCAD commands in `commands.json`; server injects relevant ones into every prompt |
| **Dark / light mode** | CSS variable swap; preference saved to `localStorage` |
| **Export chat** | Downloads the full session as a `.md` file |
| **Voice input** | Web Speech API mic button; auto-sends on speech end (Chrome/Edge) |
| **Health check** | Live status dot shows Ollama connection state; re-checks every 30 seconds |
| **Minimize widget** | Collapses to a pill shape with spring animation |
| **Quick-topic chips** | One-click prompts for common AutoCAD topics |
| **Zero dependencies** | No `npm install` — only built-in Node.js modules: `http`, `fs`, `path` |

---

## How it works

```
Browser (index.html)
  │
  │  POST /api/chat  { message, model }
  ▼
Node.js server (server.js)
  │  1. Loads chat history from chat_history.json
  │  2. Keyword-matches message against command DB
  │  3. Injects matched commands into system prompt
  │  4. Appends user message to history, saves file
  │  5. Sends full conversation to Ollama (stream: true)
  │
  │  POST http://localhost:11434/api/chat
  ▼
Ollama (local LLM)
  │  Streams NDJSON tokens back line by line
  ▼
Node.js server
  │  Converts each token → SSE frame:  data: {"token":"..."}\n\n
  │  On done → saves assistant reply to chat_history.json
  ▼
Browser ReadableStream reader
  └─ Appends each token to AI bubble in real-time
     Removes blinking cursor when done:true received
```

---

## Tech stack

| Layer | Technology |
|---|---|
| Runtime | Node.js — built-in modules only, no npm |
| AI backend | Ollama running a local LLM |
| Streaming protocol | Server-Sent Events (SSE) over HTTP |
| Frontend | Vanilla HTML, CSS, JavaScript — no frameworks |
| Storage | `chat_history.json` flat file |
| Voice | Web Speech API (`SpeechRecognition`) |
| Theming | CSS custom properties swapped at runtime |

---

## Requirements

- **Node.js** v16 or higher — [nodejs.org](https://nodejs.org)
- **Ollama** — [ollama.ai](https://ollama.ai)
- At least one Ollama model pulled (see setup)
- Modern browser — Chrome or Edge recommended (required for voice input)
- No npm packages needed

---

## Setup

### 1. Install Ollama
Download from [ollama.ai](https://ollama.ai) and install it.

### 2. Pull a model

```bash
ollama pull llama3        # Recommended — best general knowledge
ollama pull mistral       # Faster, lighter
ollama pull codellama     # Best for AutoLISP scripting questions
```

### 3. Start Ollama

```bash
ollama serve
```

### 4. Clone and run

```bash
git clone https://github.com/YOUR_USERNAME/cadmind.git
cd cadmind
node server.js
```

### 5. Open browser

```
http://localhost:3000
```

---

## Project structure

```
cadmind/
├── server.js              ← Node.js HTTP server + Ollama proxy
├── chat_history.json      ← Auto-created at runtime (gitignored)
├── .gitignore
├── README.md
├── REQUIREMENTS.md
└── public/
    ├── index.html         ← Full UI: widget, CSS, JavaScript
    └── commands.json      ← AutoCAD command reference (60+ commands)
```

---

## API reference

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/` | Serves `index.html` |
| `GET` | `/api/status` | Pings Ollama; returns `{ ok, models[] }` |
| `POST` | `/api/chat` | Main chat — body `{ message, model }`; response is SSE stream |
| `GET` | `/api/history` | Returns full chat history array |
| `POST` | `/api/clear-history` | Wipes `chat_history.json` |
| `GET` | `/api/commands` | Returns full command DB array |

---

## Recommended models

| Model | Best for |
|---|---|
| `llama3` | General AutoCAD help, most accurate |
| `mistral` | Faster responses, good for lookups |
| `codellama` | AutoLISP scripting and macros |
| `phi3` | Low-resource machines |

---

## Limitations

- Voice input requires Chrome or Edge (Web Speech API)
- Ollama must be running before starting the server
- History context is capped at last 20 messages per request
- `chat_history.json` is plain text — do not store sensitive information

---

## License

MIT
