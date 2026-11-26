// Shared lead store: one list of leads for the whole team, kept on the server
// in data/leads.json. Every screen (Lead Hunter, Audit, Outreach, CRM) reads
// and updates this list through /api/leads.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(root, 'data');
const file = path.join(dataDir, 'leads.json');

const STATUSES = ['new', 'audited', 'contacted', 'demo_scheduled', 'closed_won', 'closed_lost'];
const MAX_LEADS = 5000;
// Fields a client may change on an existing lead.
const EDITABLE = [
  'companyName', 'contactName', 'role', 'email', 'phone', 'website', 'niche', 'location',
  'techStack', 'estimatedRevenue', 'leadScore', 'status', 'inPipeline', 'notes',
];

/** @type {Map<string, any> | null} */
let leads = null;

function load() {
  if (leads) return leads;
  leads = new Map();
  try {
    const arr = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(arr)) for (const l of arr) if (l && typeof l.id === 'string') leads.set(l.id, l);
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[leadStore] Could not read', file, err.message);
  }
  return leads;
}

function save() {
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify([...leads.values()], null, 2));
  fs.renameSync(tmp, file); // atomic replace, so a crash never leaves half a file
}

function badRequest(msg) {
  return Object.assign(new Error(msg), { status: 400 });
}

function clean(patch) {
  const out = {};
  for (const k of EDITABLE) if (k in patch) out[k] = patch[k];
  if ('status' in out && !STATUSES.includes(out.status)) throw badRequest(`Invalid status "${out.status}"`);
  if ('inPipeline' in out) out.inPipeline = !!out.inPipeline;
  if ('notes' in out && typeof out.notes !== 'string') throw badRequest('notes must be a string');
  return out;
}

/** Newest first. */
export function listLeads() {
  return [...load().values()].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

/**
 * Add leads. A lead whose id already exists is left as it is (so a repeat
 * search never overwrites stage or notes), except that `inPipeline: true`
 * is applied, so "add to CRM" works for leads already in the list.
 */
export function addLeads(incoming) {
  if (!Array.isArray(incoming)) throw badRequest('Expected { leads: [...] }');
  const store = load();
  const now = new Date().toISOString();
  let added = 0;
  for (const raw of incoming) {
    if (!raw || typeof raw.id !== 'string' || !raw.id || typeof raw.companyName !== 'string') {
      throw badRequest('Each lead needs a string id and companyName');
    }
    const existing = store.get(raw.id);
    if (existing) {
      if (raw.inPipeline && !existing.inPipeline) {
        existing.inPipeline = true;
        existing.updatedAt = now;
      }
      continue;
    }
    if (store.size >= MAX_LEADS) throw Object.assign(new Error(`Lead limit (${MAX_LEADS}) reached`), { status: 409 });
    if (raw.status && !STATUSES.includes(raw.status)) throw badRequest(`Invalid status "${raw.status}"`);
    store.set(raw.id, {
      ...raw,
      status: raw.status || 'new',
      inPipeline: !!raw.inPipeline,
      notes: typeof raw.notes === 'string' ? raw.notes : '',
      createdAt: raw.createdAt || now,
      updatedAt: now,
    });
    added++;
  }
  save();
  return { added };
}

export function updateLead(id, patch) {
  const store = load();
  const lead = store.get(id);
  if (!lead) throw Object.assign(new Error('Lead not found'), { status: 404 });
  Object.assign(lead, clean(patch || {}), { updatedAt: new Date().toISOString() });
  save();
  return lead;
}

export function deleteLead(id) {
  const store = load();
  if (!store.delete(id)) throw Object.assign(new Error('Lead not found'), { status: 404 });
  save();
}
