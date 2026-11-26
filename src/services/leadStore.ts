// Browser side of the shared lead store (server/leadStore.mjs).
// One list of leads for every screen; changes go to the server and every
// component using useLeads() re-renders. Re-syncs on focus and every 20s so
// teammates' changes show up.
import { useSyncExternalStore } from 'react';
import type { Lead } from './leadScraper';

interface StoreState {
  leads: Lead[];
  loaded: boolean;
  error: string | null;
}

let state: StoreState = { leads: [], loaded: false, error: null };
const listeners = new Set<() => void>();

function setState(patch: Partial<StoreState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error || `Request failed (${r.status})`);
  return data as T;
}

export async function refreshLeads(): Promise<void> {
  try {
    const leads = await request<Lead[]>('/api/leads');
    setState({ leads, loaded: true, error: null });
  } catch (e) {
    setState({ loaded: true, error: (e as Error).message });
  }
}

/** One-time move of leads saved by the old browser-only version into the shared store. */
async function migrateLocalLeads(): Promise<void> {
  const KEYS = { hunter: 'ai_agency_leads', crm: 'ai_agency_crm_leads' };
  let hunter: Lead[] = [];
  let crm: Lead[] = [];
  try {
    hunter = JSON.parse(localStorage.getItem(KEYS.hunter) || '[]');
    crm = JSON.parse(localStorage.getItem(KEYS.crm) || '[]');
  } catch {
    return;
  }
  if (!Array.isArray(hunter) || !Array.isArray(crm) || hunter.length + crm.length === 0) return;

  const byId = new Map<string, Lead>();
  for (const l of hunter) if (l?.id) byId.set(l.id, l);
  // CRM copies win: they carry the pipeline stage.
  for (const l of crm) if (l?.id) byId.set(l.id, { ...l, inPipeline: true });
  await request('/api/leads', { method: 'POST', body: JSON.stringify({ leads: [...byId.values()] }) });
  localStorage.removeItem(KEYS.hunter);
  localStorage.removeItem(KEYS.crm);
}

let started = false;
function start() {
  if (started) return;
  started = true;
  migrateLocalLeads()
    .catch((e) => console.warn('[leadStore] Migration of browser leads failed:', e))
    .finally(refreshLeads);
  window.addEventListener('focus', () => void refreshLeads());
  setInterval(() => {
    if (document.visibilityState === 'visible') void refreshLeads();
  }, 20000);
}

function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** All leads (newest first), plus load state. */
export function useLeads(): StoreState {
  return useSyncExternalStore(subscribe, () => state);
}

/** Current leads without subscribing (for use inside callbacks/timers). */
export const getLeads = (): Lead[] => state.leads;

/** Add leads; ones already in the store are kept as they are. Returns how many were new. */
export async function addLeads(newLeads: Lead[]): Promise<number> {
  if (newLeads.length === 0) return 0;
  const res = await request<{ added: number; leads: Lead[] }>('/api/leads', {
    method: 'POST',
    body: JSON.stringify({ leads: newLeads }),
  });
  setState({ leads: res.leads, error: null });
  return res.added;
}

export async function updateLead(id: string, patch: Partial<Lead>): Promise<void> {
  const before = state.leads;
  // Optimistic: show the change now, roll back if the server refuses it.
  setState({ leads: before.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  try {
    const saved = await request<Lead>(`/api/leads/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setState({ leads: state.leads.map((l) => (l.id === id ? saved : l)), error: null });
  } catch (e) {
    setState({ leads: before, error: (e as Error).message });
    throw e;
  }
}

/** Put a lead in the CRM pipeline (adding it to the store first if needed). */
export async function addToPipeline(lead: Lead, patch: Partial<Lead> = {}): Promise<void> {
  if (!state.leads.some((l) => l.id === lead.id)) {
    await addLeads([{ ...lead, ...patch, inPipeline: true }]);
    return;
  }
  await updateLead(lead.id, { ...patch, inPipeline: true });
}

export async function deleteLead(id: string): Promise<void> {
  const before = state.leads;
  setState({ leads: before.filter((l) => l.id !== id) });
  try {
    await request(`/api/leads/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (e) {
    setState({ leads: before, error: (e as Error).message });
    throw e;
  }
}
