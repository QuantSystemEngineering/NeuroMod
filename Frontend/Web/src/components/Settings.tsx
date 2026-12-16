import React, { useState, useCallback } from 'react';
import { Check, Palette, RotateCcw, Save, ArrowLeft } from 'lucide-react';
import {
  THEME_TEMPLATES,
  NEUTRAL_TIER_METADATA,
  type ThemeTemplateId,
  getThemeTemplate,
  themeStore,
  useThemeTemplate,
} from '../services/ThemeStore';

const SETTINGS_STORAGE_KEY = 'neuromod.ui.settings';

export interface StudioSettingsState {
  audioLatency: number;
  midiChannel: number;
  quantization: number;
  autoSave: boolean;
  notifications: boolean;
  debugMode: boolean;
  reaperOscPort: number;
  wsPort: number;
  modelQuality: 'fast' | 'balanced' | 'quality';
  creativityLevel: number;
}

const DEFAULT_STUDIO_SETTINGS: StudioSettingsState = {
  audioLatency: 128,
  midiChannel: 1,
  quantization: 16,
  autoSave: true,
  notifications: true,
  debugMode: true,
  reaperOscPort: 8000,
  wsPort: 3001,
  modelQuality: 'balanced',
  creativityLevel: 70,
};

function loadInitialSettings(): StudioSettingsState {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return { ...DEFAULT_STUDIO_SETTINGS, ...parsed };
        }
      }
    }
  } catch (_) {}
  return { ...DEFAULT_STUDIO_SETTINGS };
}

export interface SettingsProps {
  onLog?: (msg: string, type?: 'info' | 'error' | 'success') => void;
  onClose?: () => void;
}

export const Settings: React.FC<SettingsProps> = ({ onLog, onClose }) => {
  const activeThemeId = useThemeTemplate();
  const activeTemplate = getThemeTemplate(activeThemeId);
  const [settings, setSettings] = useState<StudioSettingsState>(loadInitialSettings);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const handleSettingChange = useCallback(<K extends keyof StudioSettingsState>(
    key: K,
    value: StudioSettingsState[K]
  ) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleSelectTheme = useCallback(
    (id: ThemeTemplateId) => {
      themeStore.setTheme(id);
      const tpl = getThemeTemplate(id);
      onLog?.(`🎨 Applied UI Theme Template: ${tpl.name}`, 'success');
    },
    [onLog]
  );

  const handleSaveSettings = useCallback(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
      }
      setSavedNotice('Settings & active theme saved');
      window.setTimeout(() => setSavedNotice(null), 2200);
      onLog?.('✅ NeuroMod Studio settings saved', 'success');
    } catch (err) {
      onLog?.(`❌ Failed to save settings: ${err}`, 'error');
    }
  }, [settings, onLog]);

  const handleResetDefaults = useCallback(() => {
    themeStore.reset();
    const defaults = { ...DEFAULT_STUDIO_SETTINGS };
    setSettings(defaults);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(defaults));
      }
    } catch (_) {}
    setSavedNotice('Restored default Cyber Obsidian theme & studio settings');
    window.setTimeout(() => setSavedNotice(null), 2400);
    onLog?.('↺ Reset theme and preferences to NeuroMod defaults', 'info');
  }, [onLog]);

  return (
    <div className="settings space-y-5 p-2">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 smokey-panel rounded-xl border border-white/10 px-4 py-3">
        <div className="flex items-center space-x-3">
          {onClose && (
            <button
              onClick={onClose}
              className="px-2.5 py-1.5 rounded-lg bg-[#141522] hover:bg-white/10 text-gray-200 border border-white/10 text-xs font-mono flex items-center space-x-1 transition-all"
              title="Return to active DAW view"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          )}
          <div>
            <h1 className="text-xl font-black orbitron text-gradient tracking-wider uppercase">
              NeuroMod Studio Settings
            </h1>
            <p className="text-[11px] font-mono text-gray-400">
              Switch studio neutral color themes, audio engine preferences, and DAW sync ports
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {savedNotice && (
            <span className="text-[11px] font-mono px-2.5 py-1 rounded bg-emerald-950/70 text-emerald-300 border border-emerald-700/50">
              ✓ {savedNotice}
            </span>
          )}
          <button
            onClick={handleResetDefaults}
            className="px-3 py-1.5 rounded-lg bg-[#141522] hover:bg-white/10 text-gray-200 border border-white/10 text-xs font-mono font-bold flex items-center space-x-1.5 transition-all"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to Defaults</span>
          </button>
          <button
            onClick={handleSaveSettings}
            className="px-3.5 py-1.5 rounded-lg dnb-button text-xs font-mono font-extrabold flex items-center space-x-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Settings</span>
          </button>
        </div>
      </div>

      {/* 5 UI Theme Templates Gallery */}
      <section className="dnb-card !p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center space-x-2">
            <Palette className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-gray-200">
              UI Theme Templates ({THEME_TEMPLATES.length} Studio Presets)
            </h2>
          </div>
          <span className="text-[11px] font-mono text-gray-400">
            Active: <span className="font-bold text-gray-200">{activeTemplate.name}</span>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          {THEME_TEMPLATES.map((tpl) => {
            const p = tpl.palette;
            const isActive = activeThemeId === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleSelectTheme(tpl.id)}
                data-testid={`theme-card-${tpl.id}`}
                aria-pressed={isActive}
                className={`text-left rounded-xl p-3 border transition-all flex flex-col justify-between gap-2.5 ${
                  isActive
                    ? 'ring-2 ring-white/40 shadow-lg'
                    : 'hover:brightness-110'
                }`}
                style={{
                  backgroundColor: p.neutral800,
                  borderColor: isActive ? p.neutral100 : p.neutral600,
                  color: p.neutral300,
                }}
              >
                {/* Top Label & Badge */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded"
                      style={{
                        backgroundColor: p.neutral700,
                        color: p.neutral300,
                        border: `1px solid ${p.neutral600}`,
                      }}
                    >
                      {tpl.badge}
                    </span>
                    {isActive && (
                      <span
                        className="text-[9px] font-mono font-extrabold px-1.5 py-0.5 rounded flex items-center space-x-1"
                        style={{
                          backgroundColor: p.neutral100,
                          color: p.neutral900,
                        }}
                      >
                        <Check className="w-2.5 h-2.5" />
                        <span>Active</span>
                      </span>
                    )}
                  </div>

                  <div
                    className="text-xs font-extrabold tracking-wide leading-tight"
                    style={{ color: p.neutral100 }}
                  >
                    {tpl.name}
                  </div>
                </div>

                {/* Mini DAW Elevation Preview */}
                <div
                  className="rounded-lg overflow-hidden border relative h-16 flex flex-col"
                  style={{
                    backgroundColor: p.neutral900,
                    borderColor: p.neutral600,
                  }}
                >
                  {/* Simulated Header / Transport Bar */}
                  <div
                    className="h-3.5 px-1.5 flex items-center justify-between border-b"
                    style={{
                      backgroundColor: p.neutral700,
                      borderColor: p.neutral600,
                    }}
                  >
                    <div className="flex items-center space-x-1">
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: p.accent }}
                      />
                      <span
                        className="w-6 h-1 rounded"
                        style={{ backgroundColor: p.neutral400 }}
                      />
                    </div>
                    <span
                      className="w-4 h-1 rounded"
                      style={{ backgroundColor: p.neutral300 }}
                    />
                  </div>

                  {/* Simulated Clip Arrangement Canvas + Vibrant Audio Strips */}
                  <div className="flex-1 relative p-1.5 flex flex-col justify-between">
                    <div
                      className="h-2.5 w-4/5 rounded-sm border flex items-center px-1"
                      style={{
                        backgroundColor: p.neutral800,
                        borderColor: p.neutral600,
                      }}
                    >
                      <span className="h-1 w-8 rounded-full bg-emerald-400" />
                    </div>
                    <div
                      className="h-2.5 w-3/5 self-end rounded-sm border flex items-center px-1"
                      style={{
                        backgroundColor: p.neutral700,
                        borderColor: p.neutral600,
                      }}
                    >
                      <span className="h-1 w-6 rounded-full bg-amber-400" />
                    </div>
                    {/* Playhead Line in Peak Highlight (neutral-100) */}
                    <div
                      className="absolute top-0 bottom-0 left-1/2 w-[1.5px]"
                      style={{ backgroundColor: p.neutral100 }}
                    />
                  </div>
                </div>

                {/* 8-Tier Swatch Bar */}
                <div className="grid grid-cols-8 gap-0.5 rounded overflow-hidden border" style={{ borderColor: p.neutral600 }}>
                  {NEUTRAL_TIER_METADATA.map((tier) => (
                    <div
                      key={tier.key}
                      className="h-3"
                      style={{ backgroundColor: p[tier.key] }}
                      title={`${tier.token} (${tier.role}): ${p[tier.key]} — ${tier.useCase}`}
                    />
                  ))}
                </div>

                <p className="text-[10px] font-mono leading-snug line-clamp-3" style={{ color: p.neutral400 }}>
                  {tpl.description}
                </p>
              </button>
            );
          })}
        </div>

        {/* Active 8-Tier Token Reference Table */}
        <div className="rounded-xl border border-white/10 smokey-well p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span className="font-bold text-gray-200 uppercase">
              Active 8-Tier Palette Mapping — {activeTemplate.name}
            </span>
            <span className="text-gray-400">
              Darkest Floor: {activeTemplate.palette.neutral900} • Playhead Highlight: {activeTemplate.palette.neutral100}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[10px] font-mono">
            {NEUTRAL_TIER_METADATA.map((tier) => {
              const hex = activeTemplate.palette[tier.key];
              return (
                <div
                  key={tier.key}
                  className="flex items-center space-x-2 p-2 rounded-lg border border-white/10 bg-[#0b0d16]"
                >
                  <span
                    className="w-6 h-6 rounded border border-white/10 flex-shrink-0"
                    style={{ backgroundColor: hex }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center space-x-1.5">
                      <span className="font-bold text-gray-200">{tier.token}</span>
                      <span className="text-gray-400">{hex}</span>
                    </div>
                    <div className="text-gray-400 truncate" title={`${tier.role}: ${tier.useCase}`}>
                      {tier.role} — {tier.useCase}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Studio Engine & Integration Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Audio Settings */}
        <div className="dnb-card !p-4 space-y-3">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-gray-200">
            Audio Settings
          </h2>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-mono text-gray-300 mb-1.5">
                Audio Latency (samples)
              </label>
              <select
                className="dnb-input !py-2 text-xs font-mono"
                value={settings.audioLatency}
                onChange={(e) => handleSettingChange('audioLatency', Number(e.target.value))}
              >
                <option value={64}>64 (Low latency)</option>
                <option value={128}>128 (Recommended)</option>
                <option value={256}>256 (High compatibility)</option>
                <option value={512}>512 (Maximum compatibility)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-mono text-gray-300 mb-1.5">
                Default MIDI Channel ({settings.midiChannel})
              </label>
              <input
                type="range"
                min="1"
                max="16"
                value={settings.midiChannel}
                onChange={(e) => handleSettingChange('midiChannel', Number(e.target.value))}
                className="dnb-slider"
              />
            </div>

            <div>
              <label className="block text-xs font-mono text-gray-300 mb-1.5">
                Quantization Resolution
              </label>
              <select
                className="dnb-input !py-2 text-xs font-mono"
                value={settings.quantization}
                onChange={(e) => handleSettingChange('quantization', Number(e.target.value))}
              >
                <option value={4}>1/4 Note</option>
                <option value={8}>1/8 Note</option>
                <option value={16}>1/16 Note</option>
                <option value={32}>1/32 Note</option>
              </select>
            </div>
          </div>
        </div>

        {/* Workflow Preferences */}
        <div className="dnb-card !p-4 space-y-3">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-gray-200">
            Workflow Preferences
          </h2>
          <div className="space-y-3 text-xs font-mono text-gray-300">
            <label className="flex items-center justify-between cursor-pointer p-2 rounded-lg bg-[#0b0d16] border border-white/10">
              <span>Auto-save Projects</span>
              <input
                type="checkbox"
                checked={settings.autoSave}
                onChange={(e) => handleSettingChange('autoSave', e.target.checked)}
                className="w-4 h-4 accent-emerald-400"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer p-2 rounded-lg bg-[#0b0d16] border border-white/10">
              <span>Show Engine Notifications</span>
              <input
                type="checkbox"
                checked={settings.notifications}
                onChange={(e) => handleSettingChange('notifications', e.target.checked)}
                className="w-4 h-4 accent-emerald-400"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer p-2 rounded-lg bg-[#0b0d16] border border-white/10">
              <span>Diagnostics Debug Mode</span>
              <input
                type="checkbox"
                checked={settings.debugMode}
                onChange={(e) => handleSettingChange('debugMode', e.target.checked)}
                className="w-4 h-4 accent-emerald-400"
              />
            </label>
          </div>
        </div>

        {/* DAW Integration */}
        <div className="dnb-card !p-4 space-y-3">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-gray-200">
            DAW Integration
          </h2>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-mono text-gray-300 mb-1.5">
                Reaper OSC Port
              </label>
              <input
                type="number"
                value={settings.reaperOscPort}
                onChange={(e) => handleSettingChange('reaperOscPort', Number(e.target.value))}
                className="dnb-input !py-2 text-xs font-mono"
                placeholder="8000"
              />
            </div>

            <div>
              <label className="block text-xs font-mono text-gray-300 mb-1.5">
                WebSocket Port
              </label>
              <input
                type="number"
                value={settings.wsPort}
                onChange={(e) => handleSettingChange('wsPort', Number(e.target.value))}
                className="dnb-input !py-2 text-xs font-mono"
                placeholder="3001"
              />
            </div>
          </div>
        </div>

        {/* AI Settings */}
        <div className="dnb-card !p-4 space-y-3">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-gray-200">
            AI Generation
          </h2>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-mono text-gray-300 mb-1.5">
                Model Quality
              </label>
              <select
                className="dnb-input !py-2 text-xs font-mono"
                value={settings.modelQuality}
                onChange={(e) =>
                  handleSettingChange(
                    'modelQuality',
                    e.target.value as StudioSettingsState['modelQuality']
                  )
                }
              >
                <option value="fast">Fast (Low latency)</option>
                <option value="balanced">Balanced (Recommended)</option>
                <option value="quality">High Quality (Detailed)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-mono text-gray-300 mb-1.5">
                Creativity Level ({settings.creativityLevel}%)
              </label>
              <input
                type="range"
                min="0"
                max="100"
                value={settings.creativityLevel}
                onChange={(e) => handleSettingChange('creativityLevel', Number(e.target.value))}
                className="dnb-slider"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Settings;
