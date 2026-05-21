# GridWars 🟥🟦🟩

> **Real-time shared territory capture game.** Click cells to claim them. Watch everyone else's moves happen instantly.

![GridWars Screenshot](https://i.imgur.com/placeholder.png)

**[Live Demo](#)** · **[Repo](https://github.com/yourname/gridwars)**

---

## What it does

- **40×30 grid** = 1,200 cells anyone can claim
- **Real-time**: all captures broadcast to every connected client via WebSocket
- **Leaderboard** tracking who owns the most territory
- **Cooldown system**: 3-second wait between captures (server-enforced)
- **Steal mechanic**: you can reclaim cells owned by others
- **Zoom + pan**: scroll to zoom, drag to pan the grid
- **Minimap**: always-visible overview of the full board
- **Toasts**: "Player X stole your cell!" notifications
- **Name changing**: rename yourself, all your cells update live
- **Persistence**: grid state auto-saves to JSON every 30s, survives server restarts

---

## Tech Stack

| Layer | Choice | Why |
|---|---|---|
| **Backend** | Node.js + Express | Lightweight, fast, native WS support |
| **Real-time** | `ws` (native WebSocket) | Lower overhead than Socket.io; full control |
| **Storage** | In-memory + JSON snapshot | Zero dependencies, instant reads, survives restarts |
| **Frontend** | Vanilla JS (no framework) | No build step, max portability, fast load |
| **Styling** | Pure CSS + CSS variables | Dark theme, animations, no preprocessor needed |

---

## Architecture

```
Client (Browser)
    │
    │  WebSocket (ws://)
    ▼
server.js (Node.js)
    ├── Express → serves /public/index.html
    ├── WebSocketServer → handles all real-time events
    │       ├── init    → sends full grid state to new client
    │       ├── capture → validates, updates grid, broadcasts
    │       └── rename  → updates user name across all cells
    └── In-memory grid[] array (1200 cells)
            └── grid_state.json (auto-saved every 30s)
```

### Message Protocol

```json
// Client → Server
{ "type": "capture", "cellIndex": 42 }
{ "type": "rename", "name": "Alice" }

// Server → Client
{ "type": "init", "userId": "u_abc123", "grid": [...], "stats": {...} }
{ "type": "capture", "cellIndex": 42, "userId": "u_abc123", "color": "#FF6B6B", "confirmed": true }
{ "type": "capture_rejected", "cellIndex": 42, "reason": "cooldown", "remaining": 1200 }
{ "type": "user_join", "userId": "u_xyz", "name": "Bob", "color": "#3498DB" }
```

---

## Real-time Handling

**Every capture goes through server-side validation:**

1. Client clicks a cell → sends `{ type: "capture", cellIndex: N }` over WebSocket
2. Server checks cooldown (3s per user, tracked in `clients` Map)
3. If valid: updates `grid[N]`, sends `capture` confirm to sender, broadcasts to all others
4. If invalid: sends `capture_rejected` with remaining ms → client shows cooldown bar

**Conflict resolution**: last valid write wins. The server is the single source of truth — clients never write directly, they only request and wait for server confirmation.

**Broadcast pattern**: O(n) fan-out to all connected clients. For 1,200 cells and typical concurrent users (<100), this is fine. At larger scale, Redis pub/sub + horizontal scaling would be the next step.

---

## Trade-offs

| Decision | Trade-off |
|---|---|
| In-memory state | Fast reads, but single-process only. Redis needed for multi-instance. |
| JSON snapshot (no real DB) | Simple, zero dependencies. Race conditions possible if process crashes mid-write. A WAL or SQLite would be safer. |
| Vanilla JS frontend | No reactivity system means manual DOM updates, but zero build complexity. |
| 3s cooldown | Prevents spam but might feel slow. Tunable via `COOLDOWN_MS` constant. |
| Last-write-wins conflicts | Simple and fair, but two simultaneous clicks on the same cell could flip. Acceptable for this scale. |
| No auth | Players get random IDs per session. Refresh = new identity. Adding auth (JWT/cookie) is a natural next step. |

---

## Bonus Features

- ✅ **Custom player names** (set from header, persists across all owned cells)
- ✅ **Unique colors** per player (20-color palette, avoids duplicates)
- ✅ **Cooldown indicator** with animated progress bar
- ✅ **Steal notifications** ("X stole your cell!")
- ✅ **Leaderboard** with live territory counts
- ✅ **Zoom + pan** (scroll wheel + drag)
- ✅ **Minimap** live overview canvas
- ✅ **Grid persistence** (JSON snapshot survives restarts)
- ✅ **Cell tooltips** (hover shows owner + time)
- ✅ **Capture animations** (burst on capture, shake on rejection)
- ✅ **Online count** live badge
- ✅ **Auto-reconnect** on WebSocket disconnect

---

## Run Locally

```bash
git clone https://github.com/yourname/gridwars
cd gridwars
npm install
npm start
# open http://localhost:3000
```

**Environment variables:**
```
PORT=3000   # default
```

---

## Deploy

Works on any Node.js host (Railway, Render, Fly.io, DigitalOcean App Platform):

```bash
# Railway
railway init && railway up

# Render: set build command to `npm install`, start to `npm start`
```

**Note**: For production with multiple instances, replace in-memory grid with Redis and use Redis pub/sub for WebSocket broadcasting.
