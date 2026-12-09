import { sessionStorage } from './sessionStorage';

const INDEX_KEY = 'qralalay.activePublicRequests.index.v1';
const recordKey = (id) => `qralalay.activePublicRequest.v1.${String(id).replace(/[^A-Za-z0-9_-]/g, '_')}`;

function validSession(value) {
  return value && typeof value === 'object'
    && typeof value.id === 'string' && value.id.length >= 40
    && typeof value.requestToken === 'string' && value.requestToken.length >= 40
    && typeof value.ownerId === 'string'
    && (value.terminal === true || (typeof value.qrToken === 'string' && value.qrToken.length >= 32));
}

function receiptWithinRetention(value) {
  if (value?.terminal !== true) return true;
  const timestamp = Date.parse(value.terminalAt || value.savedAt || '');
  const historyDays = Number.isInteger(value.historyRetentionDays) && value.historyRetentionDays > 0
    ? value.historyRetentionDays + 1 : 0;
  const retentionDays = Math.max(7, historyDays);
  return Number.isFinite(timestamp) && Date.now() - timestamp < retentionDays * 24 * 60 * 60 * 1000;
}

export function createActivePublicRequestStore(storage) {
  async function readAll() {
    try {
      const index = JSON.parse(await storage.getItem(INDEX_KEY) || '[]');
      if (!Array.isArray(index)) return [];
      const records = await Promise.all(index.filter((entry) => typeof entry?.id === 'string' && typeof entry?.ownerId === 'string')
        .map(async (entry) => {
          try { return JSON.parse(await storage.getItem(recordKey(entry.id)) || 'null'); }
          catch { return null; }
        }));
      return records.filter((value) => validSession(value) && receiptWithinRetention(value));
    } catch { return []; }
  }

  async function writeAll(items) {
    const valid = items.filter(validSession);
    const previous = await readIndex();
    const retainedKeys = new Set(valid.map((item) => recordKey(item.id)));
    for (const item of valid) await storage.setItem(recordKey(item.id), JSON.stringify(item));
    for (const entry of previous) if (!retainedKeys.has(recordKey(entry.id))) await storage.removeItem(recordKey(entry.id)).catch(() => {});
    await storage.setItem(INDEX_KEY, JSON.stringify(valid.map(({ id, ownerId }) => ({ id, ownerId }))));
  }

  async function readIndex() {
    try {
      const parsed = JSON.parse(await storage.getItem(INDEX_KEY) || '[]');
      return Array.isArray(parsed) ? parsed.filter((entry) => typeof entry?.id === 'string' && typeof entry?.ownerId === 'string') : [];
    } catch { return []; }
  }

  return {
    async list(ownerId) {
      const items = await readAll();
      return ownerId ? items.filter((item) => item.ownerId === ownerId) : items.filter((item) => item.ownerId === 'guest');
    },
    async get(id, ownerId) {
      const item = (await readAll()).find((candidate) => candidate.id === id && candidate.ownerId === ownerId);
      return item || null;
    },
    async findActiveForQr(qrToken, ownerId) {
      const item = (await readAll()).find((candidate) => candidate.ownerId === ownerId
        && candidate.terminal !== true && candidate.qrToken === qrToken);
      return item || null;
    },
    async save(item) {
      if (!validSession(item)) throw new Error('Active request credentials are incomplete.');
      const items = await readAll();
      const next = items.filter((candidate) => candidate.id !== item.id);
      next.unshift({ ...item, savedAt: item.savedAt || new Date().toISOString() });
      await writeAll(next);
      return item;
    },
    async update(id, ownerId, patch) {
      const items = await readAll();
      const index = items.findIndex((candidate) => candidate.id === id && candidate.ownerId === ownerId);
      if (index < 0) return null;
      items[index] = {
        ...items[index], ...patch,
        id: items[index].id,
        ownerId: items[index].ownerId,
        requestToken: items[index].requestToken,
        qrToken: items[index].qrToken,
      };
      await writeAll(items);
      return items[index];
    },
    async remove(id, ownerId) {
      const items = await readAll();
      await writeAll(items.filter((candidate) => candidate.id !== id || candidate.ownerId !== ownerId));
    },
    async clearOwner(ownerId) {
      const items = await readAll();
      await writeAll(items.filter((candidate) => candidate.ownerId !== ownerId));
    },
  };
}

export const activePublicRequests = createActivePublicRequestStore(sessionStorage);
