const http = require('http');
const fs = require('fs');
const path = require('path');

// ─── Config ───────────────────────────────────────────────────────────────────
const PORT = 3000;
const OLLAMA_HOST = 'localhost';
const OLLAMA_PORT = 11434;
const HISTORY_FILE = path.join(__dirname, 'chat_history.json');

// ─── Load AutoCAD command reference ───────────────────────────────────────────
let commandDB = [];
try {
  const raw = fs.readFileSync(path.join(__dirname, 'public', 'commands.json'), 'utf8');
  commandDB = JSON.parse(raw).commands;
  console.log(`  Loaded ${commandDB.length} AutoCAD commands into reference DB`);
} catch (e) {
  console.warn('  Warning: Could not load commands.json:', e.message);
}

// ─── Command lookup ────────────────────────────────────────────────────────────
function lookupCommands(userMessage) {
  const msg = userMessage.toUpperCase();
  const matches = commandDB.filter(c =>
    msg.includes(c.cmd) ||
    (c.alias && c.alias !== '-' && msg.includes(c.alias)) ||
    msg.toLowerCase().includes(c.cmd.toLowerCase())
  );
  return matches.slice(0, 3); // Return up to 3 relevant commands
}

function buildSystemPrompt(relevantCommands) {
  let base = `You are CADMIND, an expert AutoCAD AI assistant. You help users learn AutoCAD commands, shortcuts, tools, panel locations, and step-by-step workflows. Be concise, clear, and practical. Format responses with short paragraphs or numbered steps. Always mention the ribbon/panel location when discussing commands.`;

  if (relevantCommands.length > 0) {
    base += `\n\nRELEVANT COMMAND REFERENCE (use this for accurate answers):\n`;
    relevantCommands.forEach(c => {
      base += `\n• ${c.cmd} (alias: ${c.alias}) — ${c.desc}\n  Location: ${c.ribbon}\n  Tip: ${c.tip}`;
    });
  }

  return base;
}

// ─── Chat history helpers ──────────────────────────────────────────────────────
function loadHistory() {
  try {
    if (fs.existsSync(HISTORY_FILE)) {
      return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
    }
  } catch (e) {}
  return [];
}

function saveHistory(messages) {
  try {
    // Keep last 40 messages to avoid huge files
    const trimmed = messages.slice(-40);
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(trimmed, null, 2));
  } catch (e) {
    console.warn('Could not save history:', e.message);
  }
}

function clearHistory() {
  try {
    fs.writeFileSync(HISTORY_FILE, JSON.stringify([], null, 2));
  } catch (e) {}
}

// ─── Ollama health check ───────────────────────────────────────────────────────
function checkOllama() {
  return new Promise((resolve) => {
    const req = http.request(
      { host: OLLAMA_HOST, port: OLLAMA_PORT, path: '/api/tags', method: 'GET', timeout: 3000 },
      (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            const models = (parsed.models || []).map(m => m.name);
            resolve({ ok: true, models });
          } catch {
            resolve({ ok: true, models: [] });
          }
        });
      }
    );
    req.on('error', () => resolve({ ok: false, models: [] }));
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, models: [] }); });
    req.end();
  });
}

// ─── HTTP server ───────────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  // ── GET /api/status — Ollama health + model list ──────────────────────────
  if (req.method === 'GET' && url.pathname === '/api/status') {
    checkOllama().then(status => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(status));
    });
    return;
  }

  // ── GET /api/history ──────────────────────────────────────────────────────
  if (req.method === 'GET' && url.pathname === '/api/history') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(loadHistory()));
    return;
  }

  // ── POST /api/clear-history ───────────────────────────────────────────────
  if (req.method === 'POST' && url.pathname === '/api/clear-history') {
    clearHistory();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // ── GET /api/commands — return full command list ──────────────────────────
  if (req.method === 'GET' && url.pathname === '/api/commands') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(commandDB));
    return;
  }

  // ── POST /api/chat — main chat endpoint ──────────────────────────────────
  if (req.method === 'POST' && url.pathname === '/api/chat') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const { message, model = 'llama3' } = JSON.parse(body);

        // Load history, append new user message
        const history = loadHistory();
        history.push({ role: 'user', content: message });
        saveHistory(history);

        // Build context-aware system prompt
        const relevant = lookupCommands(message);
        const systemPrompt = buildSystemPrompt(relevant);

        // Full message array for Ollama
        const ollamaMessages = [
          { role: 'system', content: systemPrompt },
          ...history.slice(-20) // last 20 messages as context
        ];

        // Stream response — also capture full text for history
        let fullResponse = '';
        const body2 = JSON.stringify({ model, messages: ollamaMessages, stream: true });

        const ollamaReq = http.request(
          {
            host: OLLAMA_HOST, port: OLLAMA_PORT,
            path: '/api/chat', method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body2) }
          },
          (ollamaRes) => {
            res.writeHead(200, {
              'Content-Type': 'text/event-stream',
              'Cache-Control': 'no-cache',
              'Access-Control-Allow-Origin': '*'
            });

            ollamaRes.on('data', chunk => {
              const lines = chunk.toString().split('\n').filter(l => l.trim());
              lines.forEach(line => {
                try {
                  const json = JSON.parse(line);
                  if (json.message && json.message.content) {
                    fullResponse += json.message.content;
                    res.write(`data: ${JSON.stringify({ token: json.message.content })}\n\n`);
                  }
                  if (json.done) {
                    // Save assistant response to history
                    const updated = loadHistory();
                    updated.push({ role: 'assistant', content: fullResponse });
                    saveHistory(updated);
                    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
                    res.end();
                  }
                } catch {}
              });
            });

            ollamaRes.on('end', () => {
              if (!res.writableEnded) {
                res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
                res.end();
              }
            });
          }
        );

        ollamaReq.on('error', (err) => {
          if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'application/json' });
          }
          res.end(JSON.stringify({ error: 'Ollama not reachable. Run: ollama serve' }));
        });

        ollamaReq.write(body2);
        ollamaReq.end();

      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Bad request: ' + e.message }));
      }
    });
    return;
  }

  // ── Static files ──────────────────────────────────────────────────────────
  let filePath = path.join(__dirname, 'public', url.pathname === '/' ? 'index.html' : url.pathname);
  const ext = path.extname(filePath);
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[ext] || 'text/plain' });
    res.end(data);
  });
});

// ─── Startup ───────────────────────────────────────────────────────────────────
server.listen(PORT, async () => {
  console.log('\n  ╔══════════════════════════════════╗');
  console.log('  ║        CADMIND  v2.0             ║');
  console.log('  ║   AutoCAD AI Assistant           ║');
  console.log('  ╚══════════════════════════════════╝\n');
  console.log(`  Server running at http://localhost:${PORT}`);

  const status = await checkOllama();
  if (status.ok) {
    console.log(`  Ollama: CONNECTED`);
    if (status.models.length > 0) {
      console.log(`  Available models: ${status.models.join(', ')}`);
      console.log(`  Default model: ${status.models[0]}`);
    } else {
      console.log('  No models found. Run: ollama pull llama3');
    }
  } else {
    console.log('  Ollama: NOT RUNNING');
    console.log('  Start Ollama first: ollama serve');
    console.log('  Then pull a model:  ollama pull llama3');
  }
  console.log('\n  Ready. Open http://localhost:3000 in your browser.\n');
});
