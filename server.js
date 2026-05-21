const express = require('express');
const { WebSocketServer } = require('ws');
const http = require('http');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const GRID_COLS = 40;
const GRID_ROWS = 30;
const TOTAL_CELLS = GRID_COLS * GRID_ROWS;
const COOLDOWN_MS = 3000; // 3s between captures per user
const SNAPSHOT_PATH = path.join(__dirname, 'grid_state.json');

// --- Palette for user colors ---
const PALETTE = [
  '#FF6B6B','#FF8E53','#FFC300','#2ECC71','#1ABC9C',
  '#3498DB','#9B59B6','#E91E63','#00BCD4','#8BC34A',
  '#FF5722','#607D8B','#F06292','#AED581','#4FC3F7',
  '#FFB74D','#A1887F','#90A4AE','#CE93D8','#80CBC4',
];

// --- State ---
let grid = new Array(TOTAL_CELLS).fill(null); // null = unclaimed, {userId, color, name, ts}
let clients = new Map(); // ws -> { id, name, color, lastCapture }
let userCounter = 0;

// Load snapshot if exists
if (fs.existsSync(SNAPSHOT_PATH)) {
  try {
    const saved = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
    if (saved.grid && saved.grid.length === TOTAL_CELLS) {
      grid = saved.grid;
      console.log('Loaded saved grid state');
    }
  } catch (e) { console.error('Failed to load snapshot:', e.message); }
}

function saveSnapshot() {
  fs.writeFileSync(SNAPSHOT_PATH, JSON.stringify({ grid, savedAt: Date.now() }));
}
setInterval(saveSnapshot, 30000); // auto-save every 30s

function generateUserId() {
  return 'u_' + Math.random().toString(36).slice(2, 9);
}

function getRandomColor(existingColors) {
  const used = new Set(existingColors);
  const available = PALETTE.filter(c => !used.has(c));
  const pool = available.length > 0 ? available : PALETTE;
  return pool[Math.floor(Math.random() * pool.length)];
}

function getStats() {
  const counts = {};
  let claimed = 0;
  for (const cell of grid) {
    if (cell) {
      claimed++;
      counts[cell.userId] = (counts[cell.userId] || 0) + 1;
    }
  }
  const leaderboard = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([userId, count]) => {
      // Find name/color from grid
      const cell = grid.find(c => c && c.userId === userId);
      return { userId, name: cell?.name || 'Unknown', color: cell?.color, count };
    });
  return { claimed, total: TOTAL_CELLS, leaderboard };
}

function broadcast(data, excludeWs = null) {
  const msg = JSON.stringify(data);
  for (const [ws] of clients) {
    if (ws !== excludeWs && ws.readyState === 1) {
      ws.send(msg);
    }
  }
}

wss.on('connection', (ws, req) => {
  const id = generateUserId();
  const existingColors = [...clients.values()].map(c => c.color);
  const color = getRandomColor(existingColors);
  const name = `Player ${++userCounter}`;

  clients.set(ws, { id, name, color, lastCapture: 0 });

  // Send init state to new client
  ws.send(JSON.stringify({
    type: 'init',
    userId: id,
    name,
    color,
    grid,
    cols: GRID_COLS,
    rows: GRID_ROWS,
    stats: getStats(),
    onlineCount: clients.size,
  }));

  // Notify others of new user
  broadcast({ type: 'user_join', userId: id, name, color, onlineCount: clients.size }, ws);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const user = clients.get(ws);
    if (!user) return;

    if (msg.type === 'capture') {
      const { cellIndex } = msg;
      if (typeof cellIndex !== 'number' || cellIndex < 0 || cellIndex >= TOTAL_CELLS) return;

      const now = Date.now();
      const timeSinceLast = now - user.lastCapture;

      if (timeSinceLast < COOLDOWN_MS) {
        // Reject: cooldown active
        ws.send(JSON.stringify({
          type: 'capture_rejected',
          cellIndex,
          reason: 'cooldown',
          remaining: COOLDOWN_MS - timeSinceLast,
        }));
        return;
      }

      const prevOwner = grid[cellIndex];
      grid[cellIndex] = { userId: user.id, color: user.color, name: user.name, ts: now };
      user.lastCapture = now;

      const stats = getStats();
      const updateMsg = {
        type: 'capture',
        cellIndex,
        userId: user.id,
        color: user.color,
        name: user.name,
        prevOwner: prevOwner ? { userId: prevOwner.userId, name: prevOwner.name } : null,
        stats,
      };

      // Confirm to sender
      ws.send(JSON.stringify({ ...updateMsg, confirmed: true, cooldownMs: COOLDOWN_MS }));
      // Broadcast to others
      broadcast(updateMsg, ws);
    }

    if (msg.type === 'rename') {
      const newName = String(msg.name || '').trim().slice(0, 20);
      if (!newName) return;
      user.name = newName;
      // Update all cells owned by this user
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] && grid[i].userId === user.id) {
          grid[i].name = newName;
        }
      }
      broadcast({ type: 'rename', userId: user.id, name: newName, stats: getStats() });
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    broadcast({ type: 'user_leave', onlineCount: clients.size });
  });

  ws.on('error', () => clients.delete(ws));
});

// Static files
app.use(express.static(path.join(__dirname, 'public')));

// Stats API
app.get('/api/stats', (req, res) => {
  res.json({ ...getStats(), onlineCount: clients.size, grid });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`GridWars running on http://localhost:${PORT}`));

process.on('SIGINT', () => { saveSnapshot(); process.exit(0); });
