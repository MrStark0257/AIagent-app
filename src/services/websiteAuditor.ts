export interface AuditIssue {
  id: string;
  category: 'Performance' | 'SEO' | 'Mobile' | 'Security' | 'CRO';
  severity: 'Critical' | 'Warning' | 'Info';
  title: string;
  description: string;
  recommendation: string;
  impactScore: number; // 1-10
}

export interface WebsiteAuditReport {
  targetUrl: string;
  companyName: string;
  overallScore: number; // 0-100
  performanceScore: number; // 0-100
  seoScore: number; // 0-100
  mobileScore: number; // 0-100
  securityScore: number; // 0-100
  croScore: number; // 0-100
  loadTimeSeconds: number;
  estMonthlyRevenueLoss: string;
  issues: AuditIssue[];
  aiExecutiveSummary: string;
  auditTimestamp: string;
  isLiveRealTime?: boolean;
  /** 'live' = measured by /api/audit; 'sample' = placeholder numbers */
  dataSource?: 'live' | 'sample';
}

/**
 * Run a real audit through the server (/api/audit). Throws on failure —
 * we never substitute made-up numbers for a failed audit.
 */
export async function runLiveWebsiteAudit(url: string): Promise<WebsiteAuditReport> {
  let cleanUrl = url.trim();
  if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
    cleanUrl = `https://${cleanUrl}`;
  }

  const res = await fetch(`/api/audit?url=${encodeURIComponent(cleanUrl)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || typeof data.overallScore !== 'number') {
    throw new Error(data?.error || `Audit failed (${res.status})`);
  }
  const report = data as WebsiteAuditReport;
  try {
    localStorage.setItem('ai_agency_latest_audit', JSON.stringify(report));
  } catch {
    // storage full or unavailable
  }
  return report;
}

/** Most recent saved live audit for this URL, if any. */
export function getSavedLiveAudit(url?: string): WebsiteAuditReport | undefined {
  try {
    const saved = localStorage.getItem('ai_agency_latest_audit');
    if (!saved) return undefined;
    const report: WebsiteAuditReport = JSON.parse(saved);
    if (!report.isLiveRealTime) return undefined;
    if (url && normalizeHost(report.targetUrl) !== normalizeHost(url)) return undefined;
    return report;
  } catch {
    return undefined;
  }
}

function normalizeHost(u: string): string {
  try {
    return new URL(u.startsWith('http') ? u : `https://${u}`).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
}

/**
 * SAMPLE report with placeholder numbers, used only as a UI placeholder
 * before a real audit has run. Marked dataSource: 'sample' — never send
 * these numbers to a prospect.
 */
export function runWebsiteAudit(url: string, companyName?: string): WebsiteAuditReport {
  const cleanComp = companyName || url.replace(/^https?:\/\//, '').replace(/\..*$/, '');
  const formattedComp = cleanComp.charAt(0).toUpperCase() + cleanComp.slice(1);

  // Placeholder metrics (random) — not a measurement
  const perf = Math.floor(Math.random() * 25) + 50; // 50-75
  const seo = Math.floor(Math.random() * 25) + 55; // 55-80
  const mobile = Math.floor(Math.random() * 25) + 55; // 55-80
  const sec = Math.floor(Math.random() * 20) + 70; // 70-90
  const cro = Math.floor(Math.random() * 25) + 50; // 50-75

  const overall = Math.round((perf + seo + mobile + sec + cro) / 5);
  const loadTime = +(Math.random() * 2.2 + 2.2).toFixed(1); // 2.2s - 4.4s
  const revLoss = `$${(Math.random() * 9 + 4.5).toFixed(1)}k/month`;

  const issues: AuditIssue[] = [
    {
      id: 'issue-1',
      category: 'Performance',
      severity: 'Critical',
      title: 'Page Load Time Exceeds 3.8 Seconds on Mobile 🐢',
      description: `Uncompressed hero images and legacy scripts slow down LCP (Largest Contentful Paint) by ${loadTime}s.`,
      recommendation: 'Convert hero banners to WebP/AVIF and defer unused JavaScript.',
      impactScore: 9,
    },
    {
      id: 'issue-2',
      category: 'CRO',
      severity: 'Critical',
      title: 'No Clear Primary Call-To-Action (CTA) Above the Fold 🎯',
      description: 'Visitors land on the homepage without a prominent "Book a Demo" or "Call Now" button in the hero section.',
      recommendation: 'Add high-contrast floating CTA pill in top header and hero banner.',
      impactScore: 9,
    },
    {
      id: 'issue-3',
      category: 'SEO',
      severity: 'Warning',
      title: 'Missing Canonical Tags and Local Schema Markup 🔎',
      description: 'Search engines are struggling to identify primary service areas, hurting Google Maps Local Pack ranking.',
      recommendation: 'Inject LocalBusiness JSON-LD schema with verified geo-coordinates and review aggregate rating.',
      impactScore: 8,
    },
    {
      id: 'issue-4',
      category: 'Security',
      severity: 'Warning',
      title: 'HSTS (HTTP Strict Transport Security) Header Not Enforced 🛡️',
      description: 'Connection is susceptible to SSL stripping attacks during initial unencrypted HTTP handshake.',
      recommendation: 'Add Strict-Transport-Security header with max-age=31536000 and includeSubDomains.',
      impactScore: 7,
    },
    {
      id: 'issue-5',
      category: 'Mobile',
      severity: 'Info',
      title: 'Tap Targets Too Close Together on Mobile Viewports 📱',
      description: 'Navigation links in the footer have less than 48px touch padding, causing frequent misclicks on touchscreens.',
      recommendation: 'Increase touch padding to minimum 48x48px on mobile breakpoints.',
      impactScore: 6,
    },
  ];

  return {
    targetUrl: url,
    companyName: formattedComp,
    overallScore: overall,
    performanceScore: perf,
    seoScore: seo,
    mobileScore: mobile,
    securityScore: sec,
    croScore: cro,
    loadTimeSeconds: loadTime,
    estMonthlyRevenueLoss: revLoss,
    issues: issues,
    aiExecutiveSummary: `SAMPLE REPORT — these numbers are placeholders, not measurements of ${url}. Run a live audit to get real results.`,
    auditTimestamp: new Date().toLocaleTimeString(),
    isLiveRealTime: false,
    dataSource: 'sample',
  };
}
