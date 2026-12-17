# Aira — Milestone 02: Reliable Communication Layer (v0.2.0)

A small, secure Electron + Python foundation. The Electron window talks to a local Python backend over one persistent WebSocket connection with structured JSON messages, validation, request ids, timestamps and automatic reconnection.

**This milestone has no AI, no voice, no microphone, no camera and no Windows skills yet.**
The test chat only sends text to the local backend and gets a real reply back
(`<name> backend received: <text>`).

See [`docs/COMMUNICATION.md`](docs/COMMUNICATION.md) for the message envelope, message types, error codes, authentication and reconnect behavior.

## Change the app name

The name and version live in one file: `app.config.json` at the root of this folder.

```json
{ "name": "Aira", "version": "0.2.0", "dataFolder": "Aira-Python" }
```

Both the Python backend and Electron read this file. The renderer gets the name and
version from Electron through the preload bridge.

## Folder layout

```
friend/
  app.config.json          Shared name, version and data folder name
  README.md
  docs/
    COMMUNICATION.md       WebSocket protocol: envelope, types, errors, reconnect, auth
  backend/                 Python 3 backend (runs alone, no Electron needed)
    requirements.txt       Runtime packages (FastAPI, uvicorn, websockets)
    requirements-dev.txt   Runtime + test packages (pytest, httpx)
    .venv/                 Local virtual environment (not in git)
    app/
      __main__.py          python -m app entry point
      main.py              CLI: host, port, data folder, token
      config.py            Reads app.config.json, resolves the data folder
      server.py            Builds the FastAPI app, wires routes and auth
      auth.py              Checks the X-Aira-Token header on HTTP routes
      protocol.py          WebSocket envelope, validation, timestamps, error codes
      models.py            Request/response models and chat text rules
      storage.py           JSON file store for settings
      logging_setup.py     Console + rotating file log (no secrets)
      routes/
        health.py          GET /health
        chat.py            POST /api/chat/message (kept for standalone use)
        ws.py              GET /ws WebSocket endpoint + token check
      services/
        chat.py            Builds the test reply
        ws_handler.py      Validates, dispatches and catches errors per message
    tests/
      conftest.py
      test_api.py          Health, auth token, HTTP chat, safe logs
      test_websocket.py    WS auth, 20 ordered messages, validation errors, handler errors
      test_storage.py      Storage and data folder helpers
  frontend/                Electron + React + Vite + TypeScript
    package.json
    vite.config.mts
    tsconfig.json          Renderer type check
    tsconfig.electron.json Electron main/preload build
    index.html
    electron/              Main process (Node side)
      main.ts              Window, app lifecycle, CSP-safe navigation rules
      config.ts            Reads app.config.json
      protocol.ts          Envelope building and checks for backend messages
      backend-connection.ts Persistent WebSocket client, request ids, reconnect backoff
      backend-manager.ts   Starts/stops Python, restart limit, status states
      ipc.ts               Fixed list of IPC calls with input checks
      preload.ts           contextBridge API: window.aira
    src/                   Renderer (no Node access)
      main.tsx
      App.tsx
      types.ts
      lib/
        format.ts          Clock and short id labels
        validation.ts      Checks bridge results before the UI shows them
      hooks/               useAppInfo, useBackendStatus, useTestChat
      components/          TitleBar, AvatarPlaceholder, StatusIndicator, TestChatPanel
      styles/global.css    Dark theme, responsive layout
    tests/
      connection.test.cjs  Real backend: wrong token, reconnect after restart
```

## Requirements

- Windows 10 or 11
- Python 3.11 or newer (tested on Python 3.15.2)
- Node.js 20 or newer (tested on Node 26.14.0)

## 1. Set up and test the backend (alone)

From `friend/backend`:

```bash
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements-dev.txt
```

Run the backend tests:

```bash
.venv/Scripts/python.exe -m pytest -q
```

Start the backend by itself:

```bash
.venv/Scripts/python.exe -m app --port 8765
```

- It binds **127.0.0.1 only**.
- Every HTTP request needs the `X-Aira-Token` header.
- The WebSocket at `ws://127.0.0.1:8765/ws` needs the same token in the `X-Aira-Token` header of the handshake. A missing or wrong token is rejected.
- When Electron starts it, Electron passes the per-launch token in `AIRA_AUTH_TOKEN`.
- When started alone without a token, the backend makes a random token for this
  session and saves it to `<data folder>/session_token.txt`. The token is never logged.

Test the HTTP side with curl (replace the token with the file content):

```bash
curl -H "X-Aira-Token: <token>" http://127.0.0.1:8765/health
curl -X POST -H "X-Aira-Token: <token>" -H "Content-Type: application/json" \
  -d "{\"message\":\"ping\"}" http://127.0.0.1:8765/api/chat/message
```

Data folder: `%APPDATA%\Aira-Python` (settings in `settings.json`, log in `logs\backend.log`).
Use `--data-dir <path>` to change it.

## 2. Set up and test the frontend

From `friend/frontend`:

```bash
npm install
npm run typecheck
npm run build
npm run test:connection
```

`npm run test:connection` starts the real Python backend and checks the Electron WebSocket client:
a wrong token is rejected, a backend restart is detected, and messages work again after reconnect.

If `npm start` reports that Electron is missing, run `node node_modules/electron/install.js`
once to download the Electron binary, then run `npm start` again.

## 3. Start the whole app

Electron starts Python by itself, waits for `/health`, opens the WebSocket, and stops Python on exit.
From `friend/frontend`, after `npm run build`:

```bash
npm start
```

The window shows the Aira dashboard. When the WebSocket is open the status shows
**Connected**. Type `ping` in the test chat and press Send. The backend replies
`Aira backend received: ping`. Each message shows its short request id and time.

How Electron finds Python: `AIRA_PYTHON` env var, then `backend/.venv/Scripts/python.exe`,
then `python` on PATH. The data folder can be changed with `AIRA_DATA_DIR`.

## Development mode (hot reload for the UI)

Terminal 1: `npm run dev:renderer` (Vite on http://127.0.0.1:5173)
Terminal 2: `npm run dev:electron`

## Backend status states

| State | Shown as | Meaning |
| --- | --- | --- |
| starting | Starting (amber) | Python is launching for the first time |
| connected | Connected (green) | The WebSocket is open |
| reconnecting | Reconnecting (red, pulsing, with reason) | The connection was lost or Python is restarting; retries use backoff |
| disconnected | Disconnected (red + reason) | The backend stopped and the restart limit was reached, or auth failed |

If Python stops, Electron tries to restart it (3 attempts, 1.5 s apart) while the WebSocket
retries with backoff (300 ms, doubling, max 4000 ms). The **Restart backend** button starts it
again by hand and is shown in the `reconnecting` and `disconnected` states.

## Security notes

- `contextIsolation` is on, `nodeIntegration` is off, `sandbox` is on.
- The renderer has no Node access and no direct socket. It uses only the fixed `window.aira` preload API.
- The auth token is made fresh on each launch and stays in the Electron main process.
  The renderer never sees it.
- The WebSocket handshake checks the auth token before accepting the connection.
- Inputs are checked in the renderer, in Electron IPC, in Electron's backend protocol layer,
  and in FastAPI/pydantic/`protocol.py` on the backend.
- Every failure returns a structured error; unexpected handler errors are logged without secrets
  and do not stop the server or the window.
- The token is never written to the log file.
- Navigation away from the app and new windows are blocked.
