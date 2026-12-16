import React from 'react';
import { logStore, useLatestLog, useLogEntries } from '../../services/LogStore';

export const SystemLogsPanel: React.FC = React.memo(() => {
  const logs = useLogEntries();
  return (
    <div className="smokey-well backdrop-blur-md rounded-xl p-3.5 border border-emerald-900/35 shadow-xl shadow-black/60">
      <h3 className="text-xs font-bold tracking-wider text-emerald-400 uppercase mb-2.5 flex items-center space-x-2">
        <span>📋 Neural / DSP Logs</span>
      </h3>

      <div className="space-y-1 max-h-40 overflow-y-auto custom-scrollbar font-mono">
        {logs.map((log, i) => (
          <div
            key={i}
            className="text-[11px] text-gray-300 p-1.5 bg-[#0b0c14]/90 rounded border border-white/10 truncate"
            title={log}
          >
            {log}
          </div>
        ))}
      </div>

      <button
        onClick={() => logStore.clear()}
        className="w-full mt-2.5 px-3 py-1 bg-red-950/60 hover:bg-red-900/80 text-red-300 border border-red-900/50 rounded text-xs font-mono transition-all"
      >
        Clear Terminal
      </button>
    </div>
  );
});

SystemLogsPanel.displayName = 'SystemLogsPanel';

export const StatusBarLatestLog: React.FC<{ onClick: () => void }> = React.memo(({ onClick }) => {
  const latest = useLatestLog();
  return (
    <button
      onClick={onClick}
      className="text-gray-400 hover:text-cyan-300 truncate max-w-[360px] text-left transition-colors"
      title="Click to inspect full Neural/DSP Log Drawer"
    >
      {latest}
    </button>
  );
});

StatusBarLatestLog.displayName = 'StatusBarLatestLog';
