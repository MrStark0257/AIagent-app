import type { Lead } from './leadScraper';
import type { WebsiteAuditReport } from './websiteAuditor';
import { callGemini } from './geminiService';

export interface GeneratedOutreach {
  emailSubject: string;
  emailBody: string;
  linkedInInMail: string;
  coldCallScript: string;
  videoPitchScript: string;
  angle: 'audit-focused' | 'roi-focused' | 'competitor-focused';
  keyUsedIndex?: number;
  isLiveGemini?: boolean;
}

function parseLLMJson(rawText: string, lead: Lead, auditReport?: WebsiteAuditReport, angle: 'audit-focused' | 'roi-focused' | 'competitor-focused' = 'audit-focused'): any {
  let cleaned = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();

  let parsedObj: any = null;

  try {
    parsedObj = JSON.parse(cleaned);
  } catch (e1) {
    try {
      const sanitized = cleaned.replace(/"([^"\\]*(\\.[^"\\]*)*)"/g, (match) => {
        return match.replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
      });
      parsedObj = JSON.parse(sanitized);
    } catch (e2) {
      const extractField = (keys: string[]): string => {
        for (const k of keys) {
          const regex = new RegExp(`"${k}"\\s*:\\s*"([\\s\\S]*?)"(?=\\s*,\\s*"|\\s*\\})`, 'i');
          const match = cleaned.match(regex);
          if (match && match[1]) {
            return match[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').trim();
          }
        }
        return '';
      };

      parsedObj = {
        emailSubject: extractField(['emailSubject', 'subject', 'email_subject']),
        emailBody: extractField(['emailBody', 'email_body', 'body', 'email']),
        linkedInInMail: extractField(['linkedInInMail', 'linkedin_inmail', 'linkedin', 'inmail']),
        coldCallScript: extractField(['coldCallScript', 'cold_call_script', 'coldcall', 'script']),
        videoPitchScript: extractField(['videoPitchScript', 'video_pitch_script', 'video', 'video_script']),
      };
    }
  }

  const fallback = generatePersonalizedOutreach(lead, auditReport, angle);

  const emailSubject = parsedObj?.emailSubject || parsedObj?.subject || parsedObj?.email_subject || fallback.emailSubject;
  const emailBody = parsedObj?.emailBody || parsedObj?.email_body || parsedObj?.body || parsedObj?.email || fallback.emailBody;
  const linkedInInMail = parsedObj?.linkedInInMail || parsedObj?.linkedin_inmail || parsedObj?.linkedin || fallback.linkedInInMail;
  const coldCallScript = parsedObj?.coldCallScript || parsedObj?.cold_call_script || parsedObj?.coldcall || fallback.coldCallScript;
  const videoPitchScript = parsedObj?.videoPitchScript || parsedObj?.video_pitch_script || parsedObj?.video || fallback.videoPitchScript;

  return {
    emailSubject,
    emailBody,
    linkedInInMail,
    coldCallScript,
    videoPitchScript,
  };
}

export async function generateLiveOutreachWithGemini(
  lead: Lead,
  auditReport?: WebsiteAuditReport,
  angle: 'audit-focused' | 'roi-focused' | 'competitor-focused' = 'audit-focused',
  customInstruction?: string
): Promise<GeneratedOutreach> {
  const prompt = `You are an elite B2B Sales & AI Copywriting Agent. Write high-converting personalized outreach for the following client:
Company Name: ${lead.companyName}
Contact Name: ${lead.contactName} (${lead.role})
Niche: ${lead.niche}
Location: ${lead.location}
Website: ${lead.website}
Tech Stack: ${lead.techStack.join(', ')}
${auditReport?.isLiveRealTime
  ? `Live audit results (measured):
- Overall heuristic score: ${auditReport.overallScore}/100
- HTML response time: ${auditReport.loadTimeSeconds}s
- Issues found: ${auditReport.issues.map((i) => i.title).join('; ') || 'none'}`
  : 'No audit data is available for this site.'}

Rules: Only cite numbers listed above. Do not invent statistics, percentages, revenue figures, competitor benchmarks, or past client results.

Angle strategy requested: ${angle}
${customInstruction ? `Special Custom Requirement: ${customInstruction}` : ''}

Return a strictly formatted JSON object with no unescaped newlines inside string values:
{
  "emailSubject": "string",
  "emailBody": "string",
  "linkedInInMail": "string",
  "coldCallScript": "string",
  "videoPitchScript": "string"
}`;

  try {
    const { text, keyUsedIndex } = await callGemini(prompt);
    const parsed = parseLLMJson(text, lead, auditReport, angle);

    return {
      angle: angle,
      emailSubject: parsed.emailSubject,
      emailBody: parsed.emailBody,
      linkedInInMail: parsed.linkedInInMail,
      coldCallScript: parsed.coldCallScript,
      videoPitchScript: parsed.videoPitchScript,
      keyUsedIndex: keyUsedIndex,
      isLiveGemini: true,
    };
  } catch (err) {
    console.warn('[Gemini Service] Falling back to static generator:', err);
    const fallback = generatePersonalizedOutreach(lead, auditReport, angle);
    return { ...fallback, isLiveGemini: false };
  }
}


export function generatePersonalizedOutreach(
  lead: Lead,
  auditReport?: WebsiteAuditReport,
  angle: 'audit-focused' | 'roi-focused' | 'competitor-focused' = 'audit-focused'
): GeneratedOutreach {
  const comp = lead.companyName;
  const contact = (lead.contactName || '').trim();
  const words = contact.split(/\s+/);
  const firstName = !contact || /not listed|unknown/i.test(contact)
    ? 'there'
    : words[0] === 'Dr.' ? words.slice(0, 2).join(' ') : words[0];
  const site = lead.website || 'your website';

  // Only quote numbers from a real, live audit.
  const live = auditReport?.isLiveRealTime ? auditReport : undefined;
  const topIssues = live ? live.issues.slice(0, 2).map((i) => i.title) : [];
  const findingsList = topIssues.length
    ? topIssues.map((t, i) => `${i + 1}. ${t}`).join('\n')
    : '1. A few page-speed and on-page SEO items worth a look\n2. How clearly the main call-to-action stands out';
  const speedNote = live ? ` (the homepage took ${live.loadTimeSeconds}s to respond in our test)` : '';
  const scoreNote = live ? ` Our automated check scored it ${live.overallScore}/100.` : '';

  if (angle === 'audit-focused') {
    return {
      angle: 'audit-focused',
      emailSubject: live ? `Quick audit of ${comp}'s site (${live.overallScore}/100)` : `A few quick ideas for ${comp}'s website`,
      emailBody: `Hi ${firstName},

I was looking at ${comp}'s website (${site}) and ran a quick automated check.${scoreNote}

A couple of things stood out:
${findingsList}

I can put together a short write-up of the fixes. Would that be useful?

Best,
[Your Name]`,
      linkedInInMail: `Hi ${firstName}, I ran a quick automated check on ${comp}'s website${speedNote} and noted a couple of easy fixes. Happy to share the notes if useful.`,
      coldCallScript: `Hi ${firstName}, this is [Your Name]. I ran a quick check on ${comp}'s website${speedNote} and spotted a couple of fixes that could help. Could I email you a one-page summary?`,
      videoPitchScript: `Hi ${firstName}! In this short video I'm walking through ${comp}'s website and the items our audit flagged${topIssues.length ? `: ${topIssues.join(' and ')}` : ''}, plus how I'd fix them.`,
    };
  } else if (angle === 'roi-focused') {
    return {
      angle: 'roi-focused',
      emailSubject: `Could ${comp}'s website be bringing in more enquiries?`,
      emailBody: `Hi ${firstName},

For many ${lead.niche} businesses, small website issues — slow pages, a hard-to-find booking button — quietly cost enquiries.${scoreNote}

${topIssues.length ? `On ${comp}'s site, our check flagged:
${findingsList}

` : ''}I'd be glad to walk through what fixing these could mean for ${comp}, using your own numbers.

Do you have 10 minutes this week?

Best,
[Your Name]`,
      linkedInInMail: `Hi ${firstName}, I help ${lead.niche} businesses turn more website visitors into enquiries. I took a quick look at ${comp}'s site and have a few ideas — open to a short chat?`,
      coldCallScript: `Hi ${firstName}, this is [Your Name]. I work with ${lead.niche} businesses on getting more enquiries from their websites. I looked at ${comp}'s site and have a couple of specific ideas. Do you have 30 seconds?`,
      videoPitchScript: `Hi ${firstName}, here's a quick look at ${comp}'s website and the changes I think would make it easier for visitors to get in touch.`,
    };
  } else {
    return {
      angle: 'competitor-focused',
      emailSubject: `How ${comp}'s website stacks up locally`,
      emailBody: `Hi ${firstName},

I've been reviewing ${lead.niche} websites in ${lead.location} — speed, SEO basics and how easy it is to book or call.${scoreNote}

I'd be happy to run the same check on a couple of competitors you choose and send you a side-by-side.

Interested?

Best,
[Your Name]`,
      linkedInInMail: `Hi ${firstName}, I've been reviewing ${lead.niche} websites in ${lead.location}. Would a side-by-side of ${comp} vs. a couple of local competitors be useful?`,
      coldCallScript: `Hi ${firstName}, this is [Your Name]. I compare ${lead.niche} websites in ${lead.location} on speed, SEO and booking flow. Would you like a free side-by-side of ${comp} and two competitors of your choice?`,
      videoPitchScript: `Hey ${firstName}, in this video I compare ${comp}'s website with a couple of local competitors on speed, SEO basics and how easy it is to get in touch.`,
    };
  }
}
