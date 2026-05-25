const admin = require('firebase-admin');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');

// ── Config ──────────────────────────────────────────────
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
  const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'cdelu-4e564';
  admin.initializeApp({ projectId: PROJECT_ID });
}

const db = admin.firestore();

function getTimestamp(seconds, nanoseconds) {
  return new admin.firestore.Timestamp(seconds, nanoseconds || 0);
}

// ── State (evita re-procesar al reiniciar) ──────────────
const state = { lastEntryId: null };
try {
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  if (saved.lastEntryId) state.lastEntryId = saved.lastEntryId;
} catch {}
const processedIds = new Set();

// ── Helpers ──────────────────────────────────────────────
function publishToOBS(number, name, entryId, profilePicUrl) {
  const ws = new WebSocket(WS_URL);
  const timeout = setTimeout(() => { try { ws.close(); } catch {} }, 3000);
  ws.on('open', () => {
    clearTimeout(timeout);
    const payload = { type: 'TRIGGER_BALL', number, name, profilePicUrl, eventId: `obs_${entryId}` };
    if (WS_TOKEN) payload.token = WS_TOKEN;
    ws.send(JSON.stringify(payload));
    ws.close();
  });
  ws.on('error', () => clearTimeout(timeout));
}

function processEntry(entryDoc, lotteryId) {
  const uid = `${lotteryId}/${entryDoc.id}`;
  if (processedIds.has(uid)) return false;
  if (state.lastEntryId && uid <= state.lastEntryId) return false;

  const data = entryDoc.data() || {};
  const number = data.selectedNumber;
  const name = data.userName || data.userUsername || 'Alguien';
  const profilePicUrl = data.userProfilePicUrl || '';
  if (!number) return false;

  processedIds.add(uid);
  state.lastEntryId = uid;
  try { fs.writeFileSync(STATE_FILE, JSON.stringify({ lastEntryId: uid })); } catch {}

  console.log(`[+] #${number} - ${name}`);
  publishToOBS(number, name, uid, profilePicUrl);
  return true;
}

// ── Print config ────────────────────────────────────────
console.log('═══════════════════════════════════════');
console.log('  Watcher de Entradas - Loteria');
console.log('═══════════════════════════════════════');
console.log(`WS Local: ${WS_URL}`);
console.log(`Estado previo: ${state.lastEntryId ? state.lastEntryId : 'ninguno'}`);
console.log('');
console.log('Cargando loterias activas...');

// ── Busca todas las loterias y escucha sus entries ────
async function watchLotteries() {
  try {
    const lotteriesSnap = await db.collection('lotteries')
      .where('deletedAt', '==', null)
      .select()
      .get();

    console.log(`Encontradas ${lotteriesSnap.size} loteria(s) activa(s)`);
    console.log('');

    if (lotteriesSnap.empty) {
      console.log('[!] No hay loterias activas. Esperando nueva loteria...');
      // Escuchar nuevas loterias (no entries)
      db.collection('lotteries')
        .where('deletedAt', '==', null)
        .onSnapshot((snap) => {
          for (const change of snap.docChanges()) {
            if (change.type === 'added') {
              console.log(`[+] Nueva loteria detectada: ${change.doc.id}`);
              listenToLotteryEntries(change.doc.ref);
            }
          }
        });
      return;
    }

    for (const doc of lotteriesSnap.docs) {
      listenToLotteryEntries(doc.ref);
    }
  } catch (err) {
    console.error('[!] Error cargando loterias:', err.message);
    process.exit(1);
  }
}

function listenToLotteryEntries(lotteryRef, retryMs = 3000) {
  const entriesRef = lotteryRef.collection('entries');
  const fiveMinAgo = admin.firestore.Timestamp.fromMillis(Date.now() - 300000);

  const unsub = entriesRef
    .where('createdAt', '>', fiveMinAgo)
    .orderBy('createdAt', 'asc')
    .onSnapshot(
      (snapshot) => {
        if (snapshot.empty) return;
        for (const change of snapshot.docChanges()) {
          if (change.type === 'added') {
            processEntry(change.doc, lotteryRef.id);
          }
        }
      },
      (err) => {
        console.warn(`[!] Listener fallo para ${lotteryRef.id}: ${err.message}. Reintentando en ${retryMs}ms...`);
        unsub();
        setTimeout(() => listenToLotteryEntries(lotteryRef, Math.min(retryMs * 1.5, 30000)), retryMs);
      }
    );
}

// ── Start ────────────────────────────────────────────────
watchLotteries();
