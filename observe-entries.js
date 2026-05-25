const admin = require('firebase-admin');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');

// ── Config ──────────────────────────────────────────────
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'cdelu-4e564';
const WS_URL = process.env.WS_URL || 'ws://localhost:688';
const WS_TOKEN = process.env.WS_TOKEN || '';
const SA_PATH = process.env.FIREBASE_SA_PATH || path.join(__dirname, 'service-account.json');
const STATE_FILE = path.join(__dirname, '.watcher-state.json');
const POLL_INTERVAL_MS = 2000;

// ── Firebase Admin ──────────────────────────────────────
const saExists = fs.existsSync(SA_PATH);
if (saExists) {
  admin.initializeApp({ credential: admin.credential.cert(SA_PATH) });
} else {
  admin.initializeApp({ projectId: PROJECT_ID });
}

const db = admin.firestore();

// ── State (evita re-procesar al reiniciar) ──────────────
const state = { lastSeconds: null, lastNanoseconds: null };
try {
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  if (saved.lastSeconds != null) {
    state.lastSeconds = saved.lastSeconds;
    state.lastNanoseconds = saved.lastNanoseconds || 0;
  }
} catch {}

const startFrom = state.lastSeconds != null
  ? new admin.firestore.Timestamp(state.lastSeconds, state.lastNanoseconds)
  : admin.firestore.Timestamp.fromMillis(Date.now() - 10000);

// ── Helpers ──────────────────────────────────────────────
function publishToOBS(number, name, entryId) {
  const ws = new WebSocket(WS_URL);
  const timeout = setTimeout(() => { try { ws.close(); } catch {} }, 3000);

  ws.on('open', () => {
    clearTimeout(timeout);
    const payload = { type: 'TRIGGER_BALL', number, name, eventId: `obs_${entryId}` };
    if (WS_TOKEN) payload.token = WS_TOKEN;
    ws.send(JSON.stringify(payload));
    ws.close();
  });
  ws.on('error', () => clearTimeout(timeout));
}

function saveState(createdAt) {
  if (!createdAt) return;
  state.lastSeconds = createdAt.seconds;
  state.lastNanoseconds = createdAt.nanoseconds || 0;
  try { fs.writeFileSync(STATE_FILE, JSON.stringify({ lastSeconds: state.lastSeconds, lastNanoseconds: state.lastNanoseconds })); } catch {}
}

// ── Print config ────────────────────────────────────────
console.log('═══════════════════════════════════════');
console.log('  Watcher de Entradas - Loteria');
console.log('═══════════════════════════════════════');
console.log(`Proyecto: ${PROJECT_ID}`);
console.log(`Servicio: ${saExists ? 'service-account.json' : 'Application Default Credentials'}`);
console.log(`WS Local: ${WS_URL}`);
console.log(`Desde:    ${startFrom.toDate().toISOString()}`);
console.log('');

// ── Try real-time listener first ──────────────────────
function startRealtimeListener() {
  console.log('Intentando listener en tiempo real (onSnapshot)...');

  const unsub = db.collectionGroup('entries')
    .where('createdAt', '>', startFrom)
    .orderBy('createdAt', 'asc')
    .onSnapshot(
      (snapshot) => {
        if (snapshot.empty) return;
        for (const change of snapshot.docChanges()) {
          if (change.type !== 'added') continue;
          const data = change.doc.data() || {};
          const number = data.selectedNumber;
          const name = data.userName || data.userUsername || 'Alguien';
          if (!number) continue;
          console.log(`[+] #${number} - ${name}`);
          saveState(data.createdAt);
          publishToOBS(number, name, change.doc.id);
        }
      },
      (err) => {
        console.warn(`[!] onSnapshot fallo (${err.message})`);
        console.warn('Pasando a polling cada 2 segundos...');
        unsub();
        startPolling();
      }
    );
}

// ── Fallback: polling cada 2s ──────────────────────────
async function pollOnce() {
  try {
    const snapshot = await db.collectionGroup('entries')
      .where('createdAt', '>', startFrom)
      .orderBy('createdAt', 'asc')
      .limit(20)
      .get();

    if (!snapshot.empty) {
      const docs = snapshot.docs;
      for (const doc of docs) {
        const data = doc.data() || {};
        const number = data.selectedNumber;
        const name = data.userName || data.userUsername || 'Alguien';
        if (!number) continue;
        console.log(`[+] #${number} - ${name}`);
        saveState(data.createdAt);
        publishToOBS(number, name, doc.id);
      }
    }
  } catch (err) {
    if (err.message && !err.message.includes('9 [')) {
      console.warn(`[!] Poll error: ${err.message}`);
    }
  }
}

function startPolling() {
  console.log('Polling cada 2s activo...');
  pollOnce();
  setInterval(pollOnce, POLL_INTERVAL_MS);
}

// ── Start ────────────────────────────────────────────────
startRealtimeListener();
