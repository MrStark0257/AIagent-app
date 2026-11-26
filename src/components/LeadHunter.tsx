import React, { useState } from 'react';
import { type Lead, findLeads, isWorldwide } from '../services/leadScraper';
import { useLeads, getLeads, addLeads, deleteLead } from '../services/leadStore';
import { CHARACTERS } from '../data/characters';
import { Search, Sparkles, Filter, Mail, Phone, ExternalLink, Flame, UserCheck, Play, Pause, MapPin, Database, Trash2 } from 'lucide-react';
import { cartoonAudio } from '../utils/audio';
import confetti from 'canvas-confetti';

interface LeadHunterProps {
  onAuditLead: (lead: Lead) => void;
  onGenerateOutreach: (lead: Lead) => void;
  onAddToPipeline: (lead: Lead) => void;
  niche: string;
  onNicheChange: (niche: string) => void;
  location: string;
  onLocationChange: (location: string) => void;
  /** Most recent lead added by the background auto-hunter (App level). */
  lastAutoFound?: Lead;
  isAutoHunting?: boolean;
  onToggleAutoHunting?: (val: boolean) => void;
}

export const LeadHunter: React.FC<LeadHunterProps> = ({
  onAuditLead,
  onGenerateOutreach,
  onAddToPipeline,
  niche: selectedNiche,
  onNicheChange: setSelectedNiche,
  location: searchLocation,
  onLocationChange: setSearchLocation,
  lastAutoFound,
  isAutoHunting = false,
  onToggleAutoHunting,
}) => {
  const { leads, loaded, error: storeError } = useLeads();
  const regionLabel = isWorldwide(searchLocation) ? 'worldwide 🌍' : `in ${searchLocation}`;
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [isScraping, setIsScraping] = useState<boolean>(false);

  // Lead / BizDev Agent Operator (Jim)
  const leadAgent = CHARACTERS.find(c => c.id === 'jim' || c.title.includes('BizDev') || c.title.includes('Lead')) || CHARACTERS[2];

  const [agentLiveLog, setAgentLiveLog] = useState<string[]>([
    `💼 [Lead Agent ${leadAgent.name}] Connected to the team's shared lead list.`,
    `🎯 [Lead Agent ${leadAgent.name}] Ready to look up real businesses (OpenStreetMap) anywhere in the world — leave the region empty for worldwide.`
  ]);

  // Latest lead from the background auto-hunter, shown at the top of the log.
  const logLines = lastAutoFound
    ? [
        `⚡ [Lead Agent ${leadAgent.name} • AUTO-HUNT] Added ${lastAutoFound.dataSource === 'openstreetmap' ? 'OpenStreetMap listing' : 'unverified AI suggestion'} "${lastAutoFound.companyName}" (${lastAutoFound.niche}) — ${lastAutoFound.location}`,
        ...agentLiveLog,
      ]
    : agentLiveLog;

  const niches = ['All', 'E-commerce', 'SaaS', 'Real Estate', 'Dental & Healthcare', 'Local Services', 'Legal & Finance'];

  const handleRunScraper = async () => {
    cartoonAudio.playSuccess();
    setIsScraping(true);

    const activeNiche = selectedNiche === 'All' ? 'Dental & Healthcare' : selectedNiche;

    setAgentLiveLog(prev => [
      `🔎 [Lead Agent ${leadAgent.name}] Querying live business intelligence for ${activeNiche} ${regionLabel}...`,
      ...prev
    ]);

    try {
      const found = await findLeads(activeNiche, searchLocation);
      const added = await addLeads(found.filter(f => !getLeads().some(p => p.id === f.id)));
      const fromOsm = found.length > 0 && found[0].dataSource === 'openstreetmap';

      setAgentLiveLog(prev => [
        `✨ [Lead Agent ${leadAgent.name}] ${found.length === 0
          ? `No businesses found for ${activeNiche} ${regionLabel}. Try another region or niche.`
          : `Found ${found.length} ${fromOsm ? 'real OpenStreetMap listings' : 'UNVERIFIED AI suggestions'} ${regionLabel} (${added} new).`}`,
        ...prev.slice(0, 5)
      ]);

      if (found.length > 0) confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
    } catch (err) {
      console.warn('Scraper error:', err);
      setAgentLiveLog(prev => [
        `❌ [Lead Agent ${leadAgent.name}] Search failed: ${(err as Error)?.message || err}`,
        ...prev.slice(0, 5)
      ]);
    } finally {
      setIsScraping(false);
    }
  };

  const handleAddLeadToCRM = (lead: Lead) => {
    cartoonAudio.playPop();
    onAddToPipeline(lead);

    setAgentLiveLog(prev => [
      `📋 [Lead Agent ${leadAgent.name}] Handed off prospect "${lead.companyName}" to Operations Agent (Angela) for CRM pipeline!`,
      ...prev.slice(0, 5)
    ]);
  };

  const handleDeleteLead = (lead: Lead) => {
    if (!confirm(`Remove "${lead.companyName}" from the shared lead list? This also removes it from the CRM.`)) return;
    cartoonAudio.playPop(300);
    deleteLead(lead.id).catch((e) => alert(`Could not delete: ${e.message}`));
  };

  const filteredLeads = leads.filter((lead) => {
    const matchesNiche = selectedNiche === 'All' || lead.niche === selectedNiche;
    const matchesSearch =
      lead.companyName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      lead.contactName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      lead.location.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesNiche && matchesSearch;
  });

  return (
    <div className="w-full space-y-6">
      
      {/* Top Hero Banner - Powered by Lead Agent Jim */}
      <div className="cartoon-card p-6 bg-gradient-to-r from-amber-100 via-amber-50 to-sky-100 border-4 border-slate-900 shadow-[6px_6px_0px_#0f172a] rounded-2xl flex flex-wrap items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="cartoon-badge px-3 py-1 text-xs bg-amber-400 text-slate-900 rounded-full flex items-center gap-1.5 font-extrabold border border-slate-900 shadow-[1.5px_1.5px_0px_#0f172a]">
              <Sparkles className="w-3.5 h-3.5 text-amber-900" /> Module 1: Lead Hunter AI
            </span>

            {/* Lead Agent Identity Badge */}
            <span className="px-3 py-1 text-xs bg-white text-slate-900 font-extrabold rounded-full border-2 border-slate-900 flex items-center gap-1.5 shadow-[1.5px_1.5px_0px_#0f172a]">
              <UserCheck className="w-3.5 h-3.5 text-amber-600" />
              <span>OPERATED BY: {leadAgent.name} ({leadAgent.title})</span>
            </span>

            <span className="text-xs font-mono font-bold bg-slate-900 text-amber-300 px-2.5 py-1 rounded-full">
              {leads.length} Verified Prospects
            </span>

            <span className="px-2.5 py-1 text-[11px] bg-emerald-100 text-emerald-900 font-extrabold rounded-full border border-slate-900 flex items-center gap-1 shadow-[1px_1px_0px_#0f172a]">
              <Database className="w-3 h-3 text-emerald-700" />
              <span>Real-Time Sync Active</span>
            </span>
          </div>

          <h2 className="font-heading text-2xl md:text-4xl font-extrabold text-slate-900 tracking-tight">
            AI Lead Scraper & Prospect Finder 🎯
          </h2>

          {/* Lead Agent Motto & Role Quote */}
          <div className="p-2.5 bg-white/90 rounded-xl border-2 border-slate-900 shadow-[2px_2px_0px_#0f172a] text-xs font-medium text-slate-800 flex items-center gap-2">
            <span className="text-lg">💼</span>
            <div>
              <span className="font-extrabold text-slate-900">{leadAgent.name}'s Directive:</span> "{leadAgent.quote}"
            </div>
          </div>
        </div>

        <div className="space-y-2 shrink-0 flex flex-col items-end">
          <button
            onClick={handleRunScraper}
            disabled={isScraping}
            className="cartoon-button-primary px-6 py-3 text-xs sm:text-sm flex items-center gap-2.5 bg-amber-400 hover:bg-amber-300 text-slate-900 font-extrabold shadow-[4px_4px_0px_#0f172a] border-2 border-slate-900"
          >
            <Sparkles className={`w-4 h-4 ${isScraping ? 'animate-spin' : ''}`} />
            <span>{isScraping ? `${leadAgent.name} is searching ${regionLabel}...` : `✨ Find Businesses ${regionLabel}`}</span>
          </button>

          {/* AUTO-HUNTER TOGGLE BADGE */}
          <button
            onClick={() => {
              cartoonAudio.playPop();
              if (onToggleAutoHunting) {
                onToggleAutoHunting(!isAutoHunting);
              }
            }}
            className={`px-3 py-1.5 rounded-xl border-2 border-slate-900 font-mono text-[10px] font-bold flex items-center gap-1.5 shadow-[2px_2px_0px_#0f172a] transition-all cursor-pointer ${
              isAutoHunting
                ? 'bg-emerald-300 text-slate-900 hover:bg-emerald-200'
                : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
            }`}
          >
            {isAutoHunting ? (
              <>
                <span className="w-2 h-2 rounded-full bg-emerald-700 animate-ping" />
                <Pause className="w-3 h-3 text-slate-900" />
                <span>🟢 AUTO-HUNTER ACTIVE ({leadAgent.name} finding leads automatically)</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3 text-slate-700" />
                <span>⏸️ Auto-Hunter Paused (Click to resume)</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* LEAD AGENT LIVE WORK & ACTIVITY TERMINAL STREAM */}
      <div className="cartoon-card p-3.5 bg-slate-900 border-2 border-slate-900 rounded-xl font-mono text-xs text-amber-300 shadow-[3px_3px_0px_#0f172a]">
        <div className="flex justify-between items-center text-[10px] text-slate-400 pb-1.5 mb-2 border-b border-slate-800">
          <span className="flex items-center gap-1.5 font-bold text-amber-400">
            <span>💼 LEAD AGENT LIVE WORK LOG ({leadAgent.name})</span>
          </span>
          <span className="text-emerald-400 font-bold">● ONLINE • RUNNING SCRAPER PIPELINE</span>
        </div>
        <div className="bg-slate-950 p-2.5 rounded border border-slate-800 text-[11px] space-y-1 max-h-32 overflow-y-auto">
          {logLines.map((logLine, idx) => (
            <p key={idx} className="text-emerald-400 leading-snug">
              {logLine}
            </p>
          ))}
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="cartoon-card p-4 bg-white flex flex-wrap items-center justify-between gap-3">
        
        {/* Niche Filter Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 max-w-full py-1">
          <Filter className="w-4 h-4 text-slate-500 shrink-0 mr-1" />
          {niches.map((n) => (
            <button
              key={n}
              onClick={() => {
                cartoonAudio.playClick();
                setSelectedNiche(n);
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold border-2 border-slate-900 shadow-[2px_2px_0px_#0f172a] transition-all shrink-0 inline-flex items-center justify-center leading-none cursor-pointer active:translate-y-0.5 active:shadow-none ${
                selectedNiche === n
                  ? 'bg-amber-400 text-slate-900 ring-1 ring-slate-900'
                  : 'bg-slate-50 text-slate-700 hover:bg-amber-100 hover:text-slate-900'
              }`}
            >
              {n}
            </button>
          ))}
        </div>

        {/* Search & Location Inputs */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {/* Location / City Input */}
          <div
            className="flex items-center gap-2 bg-amber-50 p-2 rounded-xl border-2 border-slate-900 shadow-[2px_2px_0px_#0f172a] w-full sm:w-64"
            title="Leave empty to search worldwide, or type a city / country"
          >
            <MapPin className="w-4 h-4 text-amber-700 shrink-0" />
            <input
              type="text"
              value={searchLocation}
              onChange={(e) => setSearchLocation(e.target.value)}
              placeholder="🌍 Worldwide (or type city / country)"
              className="w-full text-xs font-bold text-slate-900 bg-transparent focus:outline-none placeholder:text-slate-500"
            />
            {!isWorldwide(searchLocation) && (
              <button
                type="button"
                onClick={() => setSearchLocation('')}
                className="shrink-0 px-1.5 py-0.5 text-[10px] font-extrabold bg-sky-200 hover:bg-sky-300 rounded border border-slate-900"
                title="Search worldwide"
              >
                🌍 Worldwide
              </button>
            )}
          </div>

          {/* Search Filter Input */}
          <div className="flex items-center gap-2 bg-slate-50 p-2 rounded-xl border-2 border-slate-900 shadow-[2px_2px_0px_#0f172a] w-full sm:w-56">
            <Search className="w-4 h-4 text-slate-500 shrink-0" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search leads..."
              className="w-full text-xs font-medium bg-transparent focus:outline-none"
            />
          </div>
        </div>

      </div>

      {storeError && (
        <div className="cartoon-card p-3 bg-rose-100 text-rose-900 text-xs font-bold">
          ⚠ Could not reach the shared lead list: {storeError}. Is the app server running?
        </div>
      )}
      {!loaded && <div className="text-sm font-bold text-slate-500">Loading the team's leads…</div>}
      {loaded && leads.length === 0 && !storeError && (
        <div className="cartoon-card p-6 bg-white text-center text-sm text-slate-600">
          No leads yet. Click <strong>Find Businesses</strong> to search {regionLabel}.
        </div>
      )}

      {/* Leads Grid Display */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredLeads.map((lead) => {
          const isAdded = !!lead.inPipeline;

          return (
            <div
              key={lead.id}
              className="cartoon-card p-5 bg-white flex flex-col justify-between hover:bg-amber-50/40 transition-all relative group"
            >
              <div>
                {/* Header Badge */}
                <div className="flex justify-between items-center mb-3">
                  <span className="font-heading text-[10px] font-extrabold px-2.5 py-0.5 bg-amber-300 border border-slate-900 rounded-full text-slate-900">
                    {lead.niche}
                  </span>
                  <div className="flex items-center gap-1 font-mono text-xs font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded border border-slate-900">
                    <Flame className="w-3.5 h-3.5 text-amber-600 fill-amber-500" />
                    <span>Score: {lead.leadScore > 0 ? lead.leadScore : 'n/a'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteLead(lead)}
                    className="p-1 rounded border border-slate-900 bg-white hover:bg-rose-200 text-slate-600 hover:text-rose-700"
                    title="Delete lead"
                    aria-label={`Delete ${lead.companyName}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Company & Contact Info */}
                <div className="flex flex-wrap items-center gap-1 mb-2">
                  {lead.dataSource === 'openstreetmap' ? (
                    <div className="text-[9px] font-mono font-bold text-slate-900 bg-emerald-400 px-2 py-0.5 rounded border border-slate-900 inline-flex items-center gap-1 shadow-[1px_1px_0px_#0f172a]">
                      <span>🗺️ Real listing · OpenStreetMap</span>
                    </div>
                  ) : lead.dataSource === 'ai-generated' ? (
                    <div className="text-[9px] font-mono font-bold text-slate-900 bg-rose-300 px-2 py-0.5 rounded border border-slate-900 inline-flex items-center gap-1 shadow-[1px_1px_0px_#0f172a]">
                      <span>⚠ AI suggestion · unverified, may not exist</span>
                    </div>
                  ) : (
                    <div className="text-[9px] font-mono font-bold text-amber-900 bg-amber-100 px-2 py-0.5 rounded border border-slate-900 inline-flex items-center gap-1 shadow-[1px_1px_0px_#0f172a]">
                      <span>🧪 Sample data · contacts are illustrative</span>
                    </div>
                  )}
                </div>
                <h3 className="font-heading text-xl font-extrabold text-slate-900 group-hover:text-amber-600 transition-colors">
                  {lead.companyName}
                </h3>
                <p className="text-xs font-bold text-slate-600 mt-0.5">
                  👤 {lead.contactName} • <span className="text-slate-500 font-normal">{lead.role}</span>
                </p>

                {/* Contact Cards */}
                <div className="my-3 p-3 bg-slate-50 rounded-xl border-2 border-slate-900 shadow-[2px_2px_0px_#0f172a] space-y-1.5 text-xs font-mono">
                  <div className="flex items-center justify-between text-slate-800">
                    <span className="flex items-center gap-1 text-slate-500"><Mail className="w-3.5 h-3.5 text-sky-600" /> Email:</span>
                    <span className="font-bold truncate max-w-[170px]">{lead.email}</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-800">
                    <span className="flex items-center gap-1 text-slate-500"><Phone className="w-3.5 h-3.5 text-emerald-600" /> Phone:</span>
                    <span className="font-bold">{lead.phone}</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-800">
                    <span className="flex items-center gap-1 text-slate-500"><ExternalLink className="w-3.5 h-3.5 text-purple-600" /> Website:</span>
                    {lead.website ? (
                      <a href={lead.website} target="_blank" rel="noreferrer" className="font-bold underline text-purple-700 truncate max-w-[150px]">
                        {lead.website.replace(/^https?:\/\//, '')}
                      </a>
                    ) : (
                      <span className="font-bold text-slate-400">Not listed</span>
                    )}
                  </div>
                </div>

                {/* Tech Stack & Financial Indicator */}
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-4">
                  <div className="flex items-center gap-1">
                    <span className="text-slate-500">Tech:</span>
                    <div className="flex gap-1">
                      {lead.techStack.length === 0 && <span className="text-[9px] font-mono text-slate-400">unknown</span>}
                      {lead.techStack.slice(0, 2).map((t, idx) => (
                        <span key={idx} className="px-1.5 py-0.2 bg-slate-200 border border-slate-900 rounded text-[9px] font-mono">
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>
                  <span className="text-amber-700 font-mono">{lead.estimatedRevenue}</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-3 border-t-2 border-slate-900 grid grid-cols-3 gap-1.5">
                <button
                  onClick={() => {
                    cartoonAudio.playPop();
                    onAuditLead(lead);
                  }}
                  className="px-2 py-1.5 bg-emerald-300 text-slate-900 font-extrabold text-[11px] rounded-lg border border-slate-900 shadow-[1px_1px_0px_#0f172a] hover:bg-emerald-400"
                  title="Run AI Website Audit"
                >
                  🔍 Audit
                </button>

                <button
                  onClick={() => {
                    cartoonAudio.playPop();
                    onGenerateOutreach(lead);
                  }}
                  className="px-2 py-1.5 bg-sky-300 text-slate-900 font-extrabold text-[11px] rounded-lg border border-slate-900 shadow-[1px_1px_0px_#0f172a] hover:bg-sky-400"
                  title="Generate Cold Outreach Email"
                >
                  ✉️ Email
                </button>

                <button
                  onClick={() => handleAddLeadToCRM(lead)}
                  disabled={isAdded}
                  className={`px-2 py-1.5 font-extrabold text-[11px] rounded-lg border border-slate-900 shadow-[1px_1px_0px_#0f172a] ${
                    isAdded
                      ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                      : 'bg-purple-300 text-slate-900 hover:bg-purple-400'
                  }`}
                  title="Add Lead to Sales CRM Pipeline"
                >
                  {isAdded ? '✓ Saved' : '+ CRM'}
                </button>
              </div>

            </div>
          );
        })}
      </div>

    </div>
  );
};
