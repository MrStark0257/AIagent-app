// Background lead discovery. Lives at the App level so it keeps running
// whichever tab is open (it used to stop when you left Lead Hunter).
import { useEffect, useRef } from 'react';
import { findLeads, type Lead } from './leadScraper';
import { addLeads, getLeads } from './leadStore';

export const AUTO_HUNT_INTERVAL_MS = 12000;
const NICHES = ['Dental & Healthcare', 'Real Estate', 'Local Services', 'Legal & Finance'];

export function useAutoHunter(
  enabled: boolean,
  niche: string,
  location: string,
  onFound: (lead: Lead) => void
) {
  // Refs so changing the filters doesn't restart the timer.
  const latest = useRef({ niche, location, onFound });
  useEffect(() => {
    latest.current = { niche, location, onFound };
  }, [niche, location, onFound]);

  useEffect(() => {
    if (!enabled) return;
    let busy = false;
    const id = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const { niche: n, location: loc, onFound: cb } = latest.current;
        const target = n === 'All' ? NICHES[Math.floor(Math.random() * NICHES.length)] : n;
        const found = await findLeads(target, loc, 1);
        const fresh = found.find((f) => !getLeads().some((l) => l.id === f.id));
        if (fresh && (await addLeads([fresh])) > 0) cb(fresh);
      } catch (e) {
        console.warn('[Auto-hunter]', e);
      } finally {
        busy = false;
      }
    }, AUTO_HUNT_INTERVAL_MS);
    return () => clearInterval(id);
  }, [enabled]);
}
