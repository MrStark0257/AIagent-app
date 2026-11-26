export interface Lead {
  id: string;
  companyName: string;
  contactName: string;
  role: string;
  email: string;
  phone: string;
  website: string;
  niche: 'E-commerce' | 'SaaS' | 'Real Estate' | 'Dental & Healthcare' | 'Local Services' | 'Legal & Finance';
  location: string;
  techStack: string[];
  estimatedRevenue: string;
  initialSeoScore: number;
  mobileResponsive: boolean;
  status: 'new' | 'audited' | 'contacted' | 'demo_scheduled' | 'closed_won' | 'closed_lost';
  leadScore: number; // 0-100
  /**
   * Where this lead came from:
   * - 'sample': built-in demo data (contacts are illustrative, not verified)
   * - 'openstreetmap': real business listing from OpenStreetMap
   * - 'ai-generated': produced by an LLM — unverified, may not exist
   */
  dataSource?: 'sample' | 'openstreetmap' | 'ai-generated';
  /** True once the lead has been added to the CRM pipeline. */
  inPipeline?: boolean;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

import { callGemini } from './geminiService';

const NOT_LISTED = 'Not listed';

/** OpenStreetMap search words for each niche (OSM knows "dentist", not "Dental & Healthcare"). */
const NICHE_KEYWORDS: Record<string, string[]> = {
  'Dental & Healthcare': ['dentist', 'clinic', 'doctors'],
  'Real Estate': ['estate agent'],
  'Legal & Finance': ['lawyer', 'accountant'],
  'Local Services': ['plumber', 'electrician', 'hairdresser', 'car repair', 'beauty salon'],
  'E-commerce': ['boutique', 'clothes shop', 'furniture shop'],
  'SaaS': ['software company', 'IT company'],
};

/** Major cities on every continent, used when no region is given. */
export const WORLD_CITIES = [
  'New York, USA', 'Los Angeles, USA', 'Chicago, USA', 'Toronto, Canada', 'Vancouver, Canada', 'Mexico City, Mexico',
  'São Paulo, Brazil', 'Buenos Aires, Argentina', 'Bogotá, Colombia', 'Santiago, Chile', 'Lima, Peru',
  'London, UK', 'Manchester, UK', 'Dublin, Ireland', 'Paris, France', 'Berlin, Germany', 'Munich, Germany',
  'Madrid, Spain', 'Barcelona, Spain', 'Rome, Italy', 'Milan, Italy', 'Amsterdam, Netherlands', 'Brussels, Belgium',
  'Zurich, Switzerland', 'Vienna, Austria', 'Stockholm, Sweden', 'Copenhagen, Denmark', 'Warsaw, Poland', 'Lisbon, Portugal',
  'Istanbul, Turkey', 'Dubai, UAE', 'Riyadh, Saudi Arabia', 'Cairo, Egypt', 'Lagos, Nigeria', 'Nairobi, Kenya',
  'Johannesburg, South Africa', 'Cape Town, South Africa', 'Mumbai, India', 'Delhi, India', 'Bangalore, India',
  'Karachi, Pakistan', 'Dhaka, Bangladesh', 'Singapore', 'Kuala Lumpur, Malaysia', 'Bangkok, Thailand', 'Jakarta, Indonesia',
  'Manila, Philippines', 'Ho Chi Minh City, Vietnam', 'Tokyo, Japan', 'Osaka, Japan', 'Seoul, South Korea',
  'Hong Kong', 'Taipei, Taiwan', 'Sydney, Australia', 'Melbourne, Australia', 'Auckland, New Zealand',
];

const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
function pickMany<T>(arr: T[], n: number): T[] {
  const copy = [...arr];
  const out: T[] = [];
  while (out.length < n && copy.length) out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  return out;
}

export const isWorldwide = (location: string) => !location.trim() || /^(world ?wide|global|anywhere|world)$/i.test(location.trim());

/** Real business listings from OpenStreetMap (via our server, which sets a proper User-Agent). */
export async function scrapeLiveBusinessesFromWeb(niche: string, location: string): Promise<Lead[]> {
  const keyword = pick(NICHE_KEYWORDS[niche] || [niche]);
  const res = await fetch(`/api/places?q=${encodeURIComponent(`${keyword} in ${location}`)}`);
  if (!res.ok) return [];
  const items = await res.json();
  if (!Array.isArray(items)) return [];

  return items.map((item: any, idx: number): Lead => {
    const addr = item.address || {};
    const tags = item.extratags || {};
    const name = (item.name || addr.amenity || addr.shop || addr.office || item.display_name?.split(',')[0] || 'Unnamed business').trim();
    const street = [addr.house_number, addr.road].filter(Boolean).join(' ');
    const city = addr.city || addr.town || addr.village || addr.state || '';
    let website: string = tags.website || tags['contact:website'] || '';
    if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;
    const phone: string = tags.phone || tags['contact:phone'] || '';
    const email: string = tags.email || tags['contact:email'] || '';

    // Score = how much verified contact info OpenStreetMap has for this business.
    const leadScore = 40 + (website ? 25 : 0) + (phone ? 20 : 0) + (email ? 15 : 0);

    return {
      id: `osm-lead-${item.osm_type || 'x'}-${item.osm_id || `${Date.now()}-${idx}`}`,
      companyName: name,
      contactName: NOT_LISTED,
      role: 'Owner / manager (not listed)',
      email: email || NOT_LISTED,
      phone: phone || NOT_LISTED,
      website,
      niche: (niche as Lead['niche']) || 'Local Services',
      location: [street, city, addr.country].filter(Boolean).join(', ') || location,
      techStack: [],
      estimatedRevenue: 'Revenue unknown',
      initialSeoScore: 0,
      mobileResponsive: false,
      status: 'new',
      leadScore,
      dataSource: 'openstreetmap',
    };
  });
}

/**
 * Find leads in a region, or worldwide when the region is empty
 * (searches a random set of cities across all continents).
 * Real OpenStreetMap listings first; if none, AI suggestions marked unverified.
 */
export async function findLeads(niche: string, location: string, citiesPerWorldSearch = 4): Promise<Lead[]> {
  const places = isWorldwide(location) ? pickMany(WORLD_CITIES, citiesPerWorldSearch) : [location.trim()];
  const real: Lead[] = [];
  for (const place of places) {
    try {
      for (const lead of await scrapeLiveBusinessesFromWeb(niche, place)) {
        if (!real.some((r) => r.id === lead.id)) real.push(lead);
      }
    } catch (e) {
      console.warn(`[Lead Hunter] OpenStreetMap lookup failed for ${place}:`, e);
    }
  }
  if (real.length > 0) return real;

  try {
    return await scrapeLiveLeadsWithGemini(niche, isWorldwide(location) ? places[0] : location);
  } catch (e) {
    console.warn('[Lead Hunter] AI lead suggestions failed:', e);
    return [];
  }
}

export async function scrapeLiveLeadsWithGemini(
  niche: string,
  location: string
): Promise<Lead[]> {
  const prompt = `You are a real-world B2B sales intelligence agent. Suggest 6 real businesses you know of for the following target location:
Niche/Industry: ${niche}
Location/City: ${location}

Provide exact JSON array with 6 lead objects. Each object must have:
- companyName: (A real business in that city. If you are not confident it exists, omit it.)
- contactName: (Owner or executive name)
- role: (e.g. Founder, CEO, Owner, Marketing Director)
- email: (Business email address)
- phone: (Phone number formatted like +1 (512) 454-9123)
- website: (Working domain starting with https://)
- techStack: (Array of 3-4 technologies like ["WordPress", "Google Analytics", "Shopify"])
- estimatedRevenue: (e.g. "$1.5M/yr")

Return ONLY a valid JSON array of objects:
[
  {
    "companyName": "...",
    "contactName": "...",
    "role": "...",
    "email": "...",
    "phone": "...",
    "website": "...",
    "techStack": ["..."],
    "estimatedRevenue": "..."
  }
]`;

  const { text } = await callGemini(prompt);
  try {
    let cleaned = text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
    
    try {
      cleaned = cleaned.replace(/"([^"\\]*(\\.[^"\\]*)*)"/g, (match) => match.replace(/\n/g, '\\n'));
    } catch (e) {}

    const items = JSON.parse(cleaned);

    if (Array.isArray(items) && items.length > 0) {
      return items.map((item: any, idx: number): Lead => {
        let webUrl = item.website || '';
        if (webUrl && !webUrl.startsWith('http')) webUrl = `https://${webUrl}`;

        return {
          id: `ai-lead-${Date.now()}-${idx}`,
          companyName: item.companyName || `${niche} Company ${idx + 1}`,
          contactName: item.contactName || NOT_LISTED,
          role: item.role || 'Owner / Executive',
          email: item.email || NOT_LISTED,
          phone: item.phone || NOT_LISTED,
          website: webUrl,
          niche: (niche as Lead['niche']) || 'Local Services',
          location: location || 'Austin, TX',
          techStack: Array.isArray(item.techStack) ? item.techStack : [],
          estimatedRevenue: item.estimatedRevenue ? `${item.estimatedRevenue} (AI guess)` : 'Revenue unknown',
          initialSeoScore: 0,
          mobileResponsive: true,
          status: 'new',
          leadScore: 0, // unverified — not scored
          dataSource: 'ai-generated',
        };
      });
    }
  } catch (err) {
    console.warn('[Lead Hunter] AI lead parsing failed:', err);
  }
  return [];
}
