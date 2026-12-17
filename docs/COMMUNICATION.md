# Aira communication layer

This document describes how the Electron frontend and the Python backend talk to each other in version 0.3.0.

## Overview

- Electron main process owns **one persistent WebSocket connection** to the Python backend: `ws://127.0.0.1:<port>/ws`.
- The renderer has no Node access and no network access to the backend. It calls the small `window.aira` preload API. Electron main sends request envelopes over the WebSocket and returns the result to the renderer over IPC.
- The backend port is chosen fresh on each Electron launch and binds `127.0.0.1` only.
- There is **no polling** for chat or status. The WebSocket connection is the single channel. The only HTTP call is `GET /health`, used once per launch to wait until Python is ready; the old HTTP routes `/health` and `/api/chat/message` stay for standalone use and Phase 01 tests.

## Authentication

- Electron main makes a random token per launch and passes it to Python in the `AIRA_AUTH_TOKEN` environment variable. The renderer never sees it.
- The WebSocket client sends the token in the `X-Aira-Token` header of the WebSocket handshake.
- The backend checks the token **before** it accepts the handshake, with a constant-time compare. A missing or wrong token is rejected before any message is accepted.
- A rejected attempt is logged as `WebSocket connection rejected: invalid or missing auth token`. The token is never logged.
- When the backend runs alone (no `AIRA_AUTH_TOKEN`), it makes a random token and saves it to `<data folder>/session_token.txt`.

## Message envelope

Every WebSocket message is one JSON object with exactly these fields:

```json
{
  "type": "request",
  "id": "6f1c2a4b-7e8d-4f0a-9b3c-2d5e6f7a8b9c",
  "ts": "2026-12-17T09:15:00.123Z",
  "payload": {}
}
```

| Field | Rule |
| --- | --- |
| `type` | One of `request`, `response`, `error`, `event`. The client only sends `request`. |
| `id` | 1 to 64 letters, digits or hyphens. Clients use a UUID v4. The response or error for a request carries the **same id**. Events have their own id. |
| `ts` | ISO 8601 UTC timestamp, for example `2026-12-17T09:15:00.123Z`. Non-UTC offsets are rejected. |
| `payload` | JSON object. Its shape depends on `type`. |

Limits: one text frame can be at most **16 KiB (16384 bytes)**. A chat message can be at most **4000 characters** after trimming spaces.

### Message types

| Direction | `type` | `payload` | Meaning |
| --- | --- | --- | --- |
| Client to server | `request` | `{"method": "system.ping", "params": {}}` | Check that the backend answers. |
| Client to server | `request` | `{"method": "chat.send", "params": {"message": "hello"}}` | Send test chat text. The backend stores the user message and the reply in its session list. |
| Client to server | `request` | `{"method": "chat.clear", "params": {}}` | Empty the backend chat session list. Returns how many messages were removed. |
| Server to client | `response` | `{"method": "<request method>", "result": {...}}` | Success answer for the request with the same `id`. |
| Server to client | `error` | `{"code": "INVALID_PAYLOAD", "message": "..."}` | Request failed. Same `id` as the request when the id could be read. |
| Server to client | `event` | `{"name": "server.hello", "data": {...}}` | Server notice sent right after the WebSocket opens. |

#### Examples

`system.ping` request and response:

```json
{"type":"request","id":"0b0e5b2e-6f1e-4a54-a1c7-8a1f7c0a9d11","ts":"2026-12-17T09:15:00.123Z","payload":{"method":"system.ping","params":{}}}
{"type":"response","id":"0b0e5b2e-6f1e-4a54-a1c7-8a1f7c0a9d11","ts":"2026-12-17T09:15:00.125Z","payload":{"method":"system.ping","result":{"pong":true,"app":"Aira","version":"0.3.0","time":"2026-12-17T09:15:00.125Z"}}}
```

`chat.send` request and response:

```json
{"type":"request","id":"8a1f7c0a-9d11-4a54-a1c7-6f1e4a540b0e","ts":"2026-12-17T09:15:01.000Z","payload":{"method":"chat.send","params":{"message":"ping"}}}
{"type":"response","id":"8a1f7c0a-9d11-4a54-a1c7-6f1e4a540b0e","ts":"2026-12-17T09:15:01.003Z","payload":{"method":"chat.send","result":{"reply":"Aira backend received: ping","app":"Aira","time":"2026-12-17T09:15:01.003Z"}}}
```

`chat.clear` request and response:

```json
{"type":"request","id":"1f2a3b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b","ts":"2026-12-17T09:20:00.000Z","payload":{"method":"chat.clear","params":{}}}
{"type":"response","id":"1f2a3b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b","ts":"2026-12-17T09:20:00.002Z","payload":{"method":"chat.clear","result":{"cleared":4,"app":"Aira","time":"2026-12-17T09:20:00.002Z"}}}
```

`cleared` is the number of session entries removed. Each `chat.send` adds two entries (user and assistant), so two sent messages give `cleared: 4`. A clear on an empty session returns `cleared: 0`. The connection stays open and usable.

Error for a request:

```json
{"type":"error","id":"8a1f7c0a-9d11-4a54-a1c7-6f1e4a540b0e","ts":"2026-12-17T09:15:01.003Z","payload":{"code":"INVALID_PAYLOAD","message":"message must not be blank"}}
```

Hello event (sent once after connect):

```json
{"type":"event","id":"c3f3e8e2-0d3c-4f0e-9e0b-1f2a3b4c5d6e","ts":"2026-12-17T09:14:59.900Z","payload":{"name":"server.hello","data":{"app":"Aira","version":"0.3.0","connectionId":"...","time":"2026-12-17T09:14:59.900Z"}}}
```

### Error codes

Backend error codes (in `payload.code`):

| Code | When |
| --- | --- |
| `INVALID_JSON` | The text is not valid JSON. |
| `INVALID_ENVELOPE` | Not an object, missing `type`/`id`/`ts`/`payload`, wrong field types, bad `id`, or `ts` is not ISO 8601 UTC. |
| `UNKNOWN_TYPE` | `type` is not one of `request`, `response`, `error`, `event`. |
| `UNSUPPORTED_TYPE` | A known type that the client may not send (the client only sends `request`). |
| `UNKNOWN_METHOD` | `payload.method` is not `system.ping`, `chat.send` or `chat.clear`. |
| `INVALID_PAYLOAD` | Missing or wrong `method`/`params`, blank text, text that is not a string, or text longer than 4000 characters. |
| `MESSAGE_TOO_LARGE` | The text frame is larger than 16 KiB. |
| `INTERNAL_ERROR` | A handler raised an unexpected exception. It is logged without secrets and the connection stays open. |

Electron main process error codes (shown in the chat as a short error line under the message):

| Code | When |
| --- | --- |
| `INVALID_REQUEST_ID` | The renderer sent a bad request id. |
| `INVALID_MESSAGE` | Empty, wrong type or too long text from the renderer. |
| `NOT_CONNECTED` | The WebSocket is not open. |
| `CONNECTION_LOST` | The connection closed while the request was waiting. |
| `TIMEOUT` | No answer in 8 seconds. |
| `SEND_FAILED` | The message could not be written to the socket. |
| `INVALID_RESPONSE` | The backend sent a structurally invalid message for this request. |

If the text is not valid JSON, the backend cannot read a request id, so it sends an error with a new id. For every other failure the error uses the request id from the envelope.

## Backend chat session list

- The backend keeps the current conversation in memory (`services/session.py`, exposed as `app.state.chat_session`). Each `chat.send` appends the user message and the test reply with role, text, request id and time.
- The list holds at most 400 entries; the oldest entries are dropped first.
- `chat.clear` empties the list and returns the removed count. A backend restart starts with an empty list.
- The list is not written to disk and no AI model reads it in this milestone. It is ready for a later milestone.

## Validation on both sides

- **Backend:** checks auth, size, JSON, envelope fields, allowed type, allowed method, `params` type, and message text (non-blank string, at most 4000 characters). Every failure returns a structured error. The connection stays open.
- **Electron main process:** checks the renderer input before sending (`text` is a string, not blank, at most 4000 characters, valid request id). It checks every incoming message from the backend: valid envelope, known fields, valid `id` and `ts`, matching request id and method, valid result/error payload. An invalid answer fails that request with `INVALID_RESPONSE`; an invalid event is ignored with a warning.
- **Renderer:** checks the result object returned from the preload bridge before it shows it (`src/lib/validation.ts`). Status events are also checked before the indicator changes.

## Connection and disconnection detection

- Backend: when the client goes away, the receive loop ends, the connection is removed from the active set, and the log shows `WebSocket client disconnected (<n> active)`.
- Electron main: the WebSocket `close` event changes the status to `Reconnecting` with a short reason (for example the close code or a timeout). Pending requests fail at once with `CONNECTION_LOST`.
- If Python exits, Electron also restarts the Python process (3 attempts, 1.5 s apart). The port and token stay the same for automatic restarts, so the WebSocket can reconnect to the new process.
- After 3 failed process restarts, the status becomes `Disconnected` with the reason, and the **Restart backend** button appears. A manual restart picks a new port and token.
- If the handshake is rejected (wrong token), the client stops and shows `Disconnected`.

## Reconnection with backoff

- First retry after 300 ms, then 600 ms, 1200 ms, 2400 ms, and up to 4000 ms between tries. No tight loop.
- Up to 15 connection attempts before the client stops and shows `Disconnected`.
- A successful reconnect resets the backoff.
- When the status returns to `Connected`, the chat message box works again. Messages sent after reconnect use new request ids.
- A chat request that is waiting when the connection drops fails at once with `CONNECTION_LOST`. The chat shows a short error line with a Retry button. Retry sends the same text with a new request id.
- A request with no answer after 8 seconds fails with `TIMEOUT` (also shown with Retry), so a waiting message never spins forever.

## Status indicator

| State | Shown as | Meaning |
| --- | --- | --- |
| `starting` | Starting (amber) | Python is starting for the first time. |
| `connected` | Connected (green) | The WebSocket is open. |
| `reconnecting` | Reconnecting (red, pulsing, with reason) | The connection was lost or Python is restarting. |
| `disconnected` | Disconnected (red, with reason) | The backend stopped for good or the restart limit was reached. |
