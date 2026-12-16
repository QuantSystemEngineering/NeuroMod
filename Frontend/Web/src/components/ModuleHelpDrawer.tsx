import React, { useMemo, useState } from 'react';
import { BookOpen, Search, X, ArrowRight, Keyboard } from 'lucide-react';
import { MODULE_HELP_DOCS, type ModuleHelpEntry } from '../data/moduleHelpDocs';

interface ModuleHelpDrawerProps {
  isOpen: boolean;
  initialModuleId?: string;
  onClose: () => void;
}

export const ModuleHelpDrawer: React.FC<ModuleHelpDrawerProps> = ({
  isOpen,
  initialModuleId,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(initialModuleId || MODULE_HELP_DOCS[0].id);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return MODULE_HELP_DOCS;
    return MODULE_HELP_DOCS.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.summary.toLowerCase().includes(q) ||
        m.signalFlow.toLowerCase().includes(q) ||
        m.steps.some((s) => s.toLowerCase().includes(q))
    );
  }, [search]);

  if (!isOpen) return null;

  const activeDoc: ModuleHelpEntry =
    filtered.find((m) => m.id === selectedId) || filtered[0] || MODULE_HELP_DOCS[0];

  return (
    <div
      className="fixed inset-0 z-[13000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl h-[80vh] bg-[#0b0d14] border border-white/15 rounded-2xl shadow-2xl overflow-hidden flex flex-col font-mono text-xs text-gray-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3 bg-[#121622] border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-cyan-400" />
            <div>
              <h2 className="text-sm font-bold text-white">NeuroMod Module Guide &amp; Signal-Flow Reference</h2>
              <p className="text-[10px] text-gray-400">Step-by-step usage, audio routing, and shortcuts for every DAW module</p>
            </div>
          </div>
          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search modules, routing..."
              className="w-full bg-[#0b0d14] border border-white/10 rounded-lg pl-8 pr-2.5 py-1 text-xs text-cyan-200 outline-none focus:border-cyan-400"
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-gray-300"
            title="Close Help"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: 2-Pane Module List + Detail */}
        <div className="flex-1 min-h-0 flex">
          <div className="w-64 border-r border-white/10 bg-[#0d1019] overflow-y-auto p-2 space-y-1">
            {filtered.map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => setSelectedId(doc.id)}
                className={`w-full text-left px-2.5 py-2 rounded-lg border transition ${
                  activeDoc.id === doc.id
                    ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-100 font-bold'
                    : 'bg-transparent border-transparent text-gray-400 hover:bg-white/5 hover:text-gray-200'
                }`}
              >
                <div className="text-[11px] truncate">{doc.title}</div>
                <div className="text-[9px] text-gray-500 mt-0.5">{doc.category}</div>
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            <div>
              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-white/5 border border-white/10 text-cyan-300">
                {activeDoc.category}
              </span>
              <h3 className="text-base font-bold text-white mt-2">{activeDoc.title}</h3>
              <p className="text-xs text-gray-300 mt-1 leading-relaxed">{activeDoc.summary}</p>
            </div>

            <div className="bg-[#121622] border border-white/10 rounded-lg p-3 space-y-1">
              <div className="text-[10px] uppercase font-bold text-emerald-400 flex items-center gap-1">
                <ArrowRight className="w-3 h-3" />
                <span>Audio / Data Signal Flow</span>
              </div>
              <div className="text-[11px] text-cyan-200 break-words">{activeDoc.signalFlow}</div>
            </div>

            <div className="space-y-2">
              <div className="text-[10px] uppercase font-bold text-gray-400">Step-by-Step Workflow</div>
              <ol className="space-y-2">
                {activeDoc.steps.map((step, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 bg-[#121622]/70 border border-white/5 rounded-lg p-2.5">
                    <span className="w-5 h-5 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 font-bold flex items-center justify-center flex-shrink-0 text-[10px]">
                      {idx + 1}
                    </span>
                    <span className="text-gray-200 leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            {activeDoc.shortcuts.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] uppercase font-bold text-gray-400 flex items-center gap-1">
                  <Keyboard className="w-3 h-3" />
                  <span>Key Shortcuts</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeDoc.shortcuts.map((sc) => (
                    <span
                      key={sc}
                      className="px-2 py-1 rounded bg-[#121622] border border-white/10 text-[10px] text-amber-200"
                    >
                      {sc}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
