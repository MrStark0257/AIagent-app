import { useCallback, useState } from 'react';
import { Header, type PlatformTab } from './components/Header';
import { OfficeSpace } from './components/OfficeSpace';
import { LeadHunter } from './components/LeadHunter';
import { AuditStudio } from './components/AuditStudio';
import { OutreachStudio } from './components/OutreachStudio';
import { FollowUpSequencer } from './components/FollowUpSequencer';
import { SalesPipeline } from './components/SalesPipeline';
import { HarnessStudioModal } from './components/HarnessStudioModal';
import { AddAgentModal } from './components/AddAgentModal';
import { CHARACTERS, type CartoonCharacter } from './data/characters';
import type { Lead } from './services/leadScraper';
import { addToPipeline } from './services/leadStore';
import { useAutoHunter } from './services/autoHunter';
import { getSavedLiveAudit, type WebsiteAuditReport } from './services/websiteAuditor';
import type { GeneratedOutreach } from './services/outreachGenerator';
import { ShieldCheck, Heart, Laptop } from 'lucide-react';

function alertError(action: string, e: unknown) {
  console.error(e);
  alert(`Could not ${action}: ${(e as Error)?.message || e}`);
}

function PickLeadNotice({ onGo }: { onGo: () => void }) {
  return (
    <div className="cartoon-card p-8 bg-white text-center space-y-3">
      <div className="text-4xl">🎯</div>
      <h2 className="font-heading text-2xl font-extrabold text-slate-900">Pick a lead first</h2>
      <p className="text-sm text-slate-600">Choose a business in Lead Hunter (Email button) or the CRM, then come back here.</p>
      <button onClick={onGo} className="cartoon-button-primary px-4 py-2 text-sm">Go to Lead Hunter</button>
    </div>
  );
}

export function App() {
  const [activeTab, setActiveTab] = useState<PlatformTab>('floor');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [isStudioModalOpen, setIsStudioModalOpen] = useState<boolean>(false);

  // Dynamic Agents state
  const [charactersList, setCharactersList] = useState<CartoonCharacter[]>(CHARACTERS);
  const [newlyAddedAgent, setNewlyAddedAgent] = useState<{ character: CartoonCharacter; aiEngine?: any } | null>(null);

  // Leads live in the shared server store (services/leadStore). App only
  // tracks which lead/audit the user is currently working on.
  const [selectedLead, setSelectedLead] = useState<Lead | undefined>();
  const [selectedAudit, setSelectedAudit] = useState<WebsiteAuditReport | undefined>();
  const [activeOutreach, setActiveOutreach] = useState<GeneratedOutreach | undefined>();

  const handleAddCharacter = (newChar: CartoonCharacter, initialEngine?: any) => {
    setCharactersList((prev) => [newChar, ...prev]);
    setNewlyAddedAgent({ character: newChar, aiEngine: initialEngine });
  };

  const handleAuditLead = (lead: Lead) => {
    setSelectedLead(lead);
    // AuditStudio runs a real audit for this lead's site.
    setSelectedAudit(getSavedLiveAudit(lead.website));
    setActiveTab('audit');
  };

  const handleGenerateOutreach = (lead: Lead) => {
    setSelectedLead(lead);
    // Only use real audit data in outreach; without one, copy avoids quoting numbers.
    setSelectedAudit(getSavedLiveAudit(lead.website));
    setActiveTab('outreach');
  };

  const handleAddToPipeline = (lead: Lead) => {
    addToPipeline(lead).catch((e) => alertError('add the lead to the CRM', e));
  };

  const handleOutreachWithAudit = (lead?: Lead, audit?: WebsiteAuditReport) => {
    if (lead) setSelectedLead(lead);
    if (audit) setSelectedAudit(audit);
    setActiveTab('outreach');
  };

  const handleSendToSequencer = (lead: Lead, outreach: GeneratedOutreach) => {
    setSelectedLead(lead);
    setActiveOutreach(outreach);
    handleAddToPipeline(lead);
    setActiveTab('sequencer');
  };

  const handleMoveToCRM = (lead: Lead, stage: 'demo_scheduled' | 'closed_won') => {
    addToPipeline(lead, { status: stage }).catch((e) => alertError('update the lead stage', e));
    setActiveTab('crm');
  };

  // Lead Hunter filters live here so background auto-hunting uses them on any tab.
  const [huntNiche, setHuntNiche] = useState<string>('All');
  const [huntLocation, setHuntLocation] = useState<string>(''); // empty = worldwide
  // Off by default: with a shared store, every open browser would keep adding leads.
  const [isAutoHunting, setIsAutoHunting] = useState<boolean>(() => localStorage.getItem('ai_auto_hunt') === 'on');
  const toggleAutoHunting = (val: boolean) => {
    setIsAutoHunting(val);
    localStorage.setItem('ai_auto_hunt', val ? 'on' : 'off');
  };
  const [lastAutoFound, setLastAutoFound] = useState<Lead | undefined>();
  useAutoHunter(isAutoHunting, huntNiche, huntLocation, useCallback((lead: Lead) => setLastAutoFound(lead), []));

  return (
    <div className="min-h-screen bg-grid-dots bg-[#f6f8fd] text-slate-900 flex flex-col font-['Outfit',sans-serif]">
      
      {/* Platform Top Header Bar */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        soundEnabled={soundEnabled}
        setSoundEnabled={setSoundEnabled}
        onOpenAddModal={() => setIsAddModalOpen(true)}
        onOpenHarnessStudioModal={() => setIsStudioModalOpen(true)}
      />

      {/* Main Platform Body */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-8">
        
        {/* Module 0: Autonomous Virtual Cartoon AI Office Floor */}
        {activeTab === 'floor' && (
          <OfficeSpace
            onOpenHarnessStudio={() => setIsStudioModalOpen(true)}
            onOpenAddAgent={() => setIsAddModalOpen(true)}
            newlyAddedEmployee={newlyAddedAgent}
            isAutoHunting={isAutoHunting}
            onToggleAutoHunting={toggleAutoHunting}
          />
        )}

        {/* Module 1: AI Lead Hunter & Scraper */}
        {activeTab === 'lead-hunter' && (
          <LeadHunter
            onAuditLead={handleAuditLead}
            onGenerateOutreach={handleGenerateOutreach}
            onAddToPipeline={handleAddToPipeline}
            niche={huntNiche}
            onNicheChange={setHuntNiche}
            location={huntLocation}
            onLocationChange={setHuntLocation}
            lastAutoFound={lastAutoFound}
            isAutoHunting={isAutoHunting}
            onToggleAutoHunting={toggleAutoHunting}
          />
        )}

        {/* Module 2: AI Website Audit Studio */}
        {activeTab === 'audit' && (
          <AuditStudio
            selectedLead={selectedLead}
            onGenerateOutreachWithAudit={handleOutreachWithAudit}
            onAddToCRM={(lead) => {
              if (lead) handleAddToPipeline(lead);
              setActiveTab('crm');
            }}
          />
        )}

        {/* Module 3: AI Personalized Outreach & Copywriter */}
        {(activeTab === 'outreach' || activeTab === 'sequencer') && !selectedLead && (
          <PickLeadNotice onGo={() => setActiveTab('lead-hunter')} />
        )}

        {activeTab === 'outreach' && selectedLead && (
          <OutreachStudio
            selectedLead={selectedLead}
            selectedAudit={selectedAudit}
            onSendToSequencer={handleSendToSequencer}
          />
        )}

        {/* Module 4: Automated Drip Sequencer */}
        {activeTab === 'sequencer' && selectedLead && (
          <FollowUpSequencer
            activeLead={selectedLead}
            activeOutreach={activeOutreach}
            onMoveToCRM={handleMoveToCRM}
          />
        )}

        {/* Module 5: Sales CRM Pipeline & Analytics */}
        {activeTab === 'crm' && (
          <SalesPipeline
            onSelectLead={(lead) => {
              setSelectedLead(lead);
              handleAuditLead(lead);
            }}
          />
        )}

      </main>

      {/* 3-Step Harness Studio Toggleable Modal */}
      <HarnessStudioModal
        isOpen={isStudioModalOpen}
        onClose={() => setIsStudioModalOpen(false)}
      />

      {/* Add Agent Custom Modal */}
      <AddAgentModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onAddCharacter={handleAddCharacter}
        availableCharacters={charactersList}
      />

      {/* Platform Footer */}
      <footer className="bg-white border-t-4 border-slate-900 py-6 px-4 text-center mt-12 shadow-[0_-4px_0_0_#0f172a]">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs font-bold text-slate-600">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-amber-400 border-2 border-slate-900 flex items-center justify-center text-slate-900 font-bold">
              🤖
            </span>
            <span className="font-heading text-sm text-slate-900">
              AgentHarness • Production Multi-Agent Sales Platform
            </span>
          </div>

          <div className="flex items-center gap-4 text-slate-700">
            <span className="flex items-center gap-1">
              <Laptop className="w-4 h-4 text-emerald-600" /> Runs 100% on Laptop Sandbox
            </span>
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-4 h-4 text-sky-600" /> Zero Key Leakage
            </span>
          </div>

          <div className="flex items-center gap-1 text-slate-500">
            Crafted with <Heart className="w-3.5 h-3.5 text-rose-500 fill-rose-500" /> for AI Autonomous Agents
          </div>
        </div>
      </footer>

    </div>
  );
}

export default App;
