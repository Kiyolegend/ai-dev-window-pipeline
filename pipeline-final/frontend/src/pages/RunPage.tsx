import { useState, useRef, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Stage, type MemoryEntry } from '../api/client';
import {
  Play, Download, Terminal, Brain, BarChart3, MessageSquare,
  ChevronDown, ChevronRight, Zap, ShieldCheck, CheckCircle2,
  XCircle, Clock, Wrench, AlertTriangle, SkipForward,
} from 'lucide-react';

const STAGES = [
  'planner','dbdesigner','coder','reviewer','refiner',
  'security','performance','tester','apidesigner',
  'scaffolder','frontend','documenter','devops',
];
const STAGE_LABELS: Record<string, string> = {
  planner:'Planner', dbdesigner:'DB Designer', coder:'Coder',
  reviewer:'Reviewer', refiner:'Refiner', security:'Security',
  performance:'Performance', tester:'Tester', apidesigner:'API Designer',
  scaffolder:'Scaffolder', frontend:'Frontend', documenter:'Documenter', devops:'DevOps',
};

function statusColor(s: string) {
  if (s === 'completed' || s === 'pass') return 'bg-green-900/50 text-green-400 border-green-800';
  if (s === 'error' || s === 'fail') return 'bg-red-900/50 text-red-400 border-red-800';
  if (s === 'running') return 'bg-indigo-900/50 text-indigo-400 border-indigo-800 animate-pulse';
  if (s === 'skip') return 'bg-gray-800/50 text-gray-500 border-gray-700';
  return 'bg-gray-800 text-gray-500 border-gray-700';
}

function StepIcon({ status }: { status: string }) {
  if (status === 'pass') return <CheckCircle2 className="w-4 h-4 text-green-400" />;
  if (status === 'fail') return <XCircle className="w-4 h-4 text-red-400" />;
  if (status === 'skip') return <SkipForward className="w-4 h-4 text-gray-500" />;
  if (status === 'running') return <Clock className="w-4 h-4 text-indigo-400 animate-spin" />;
  return <Clock className="w-4 h-4 text-gray-600" />;
}

interface ValStep {
  name: string; label: string; status: string; durationMs: number; errorCount: number;
}
interface RepairEntry {
  attempt: number; errorCount: number; patchedFiles: string[]; durationMs: number;
}
interface ValState {
  running: boolean;
  logs: string[];
  currentStep: string | null;
  steps: ValStep[];
  repairs: RepairEntry[];
  finalStatus: 'pass' | 'fail' | null;
  totalDurationMs: number;
  totalErrors: number;
}

export default function RunPage() {
  const { id } = useParams<{ id: string }>();
  const runId = parseInt(id!, 10);
  const qc = useQueryClient();
  const { data: run } = useQuery({ queryKey: ['run', runId], queryFn: () => api.getRun(runId), refetchInterval: 3000 });
  const [activeTab, setActiveTab] = useState<'pipeline'|'memory'|'analytics'|'validation'|'chat'>('pipeline');
  const [streamText, setStreamText] = useState<Record<string, string>>({});
  const [runningStage, setRunningStage] = useState<string | null>(null);
  const [expandedStage, setExpandedStage] = useState<string | null>(null);
  const [chatMsg, setChatMsg] = useState('');
  const [chatStream, setChatStream] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const logBoxRef = useRef<HTMLPreElement>(null);
  const { data: chatHistory = [], refetch: refetchChat } = useQuery({
    queryKey: ['chat', runId], queryFn: () => api.getChat(runId), enabled: activeTab === 'chat',
  });
  const { data: memory = [] } = useQuery({
    queryKey: ['memory', runId], queryFn: () => api.getMemory(runId), enabled: activeTab === 'memory',
  });
  const { data: analytics } = useQuery({
    queryKey: ['analytics', runId], queryFn: () => api.getAnalytics(runId), enabled: activeTab === 'analytics',
  });
  const { data: validationData, refetch: refetchValidation } = useQuery({
    queryKey: ['validation', runId],
    queryFn: async () => {
      const r = await fetch(`/api/runs/${runId}/validation`);
      return r.json();
    },
    enabled: activeTab === 'validation',
  });
  const [memorySearch, setMemorySearch] = useState('');
  const [memoryResults, setMemoryResults] = useState<MemoryEntry[] | null>(null);

  const [valState, setValState] = useState<ValState>({
    running: false, logs: [], currentStep: null,
    steps: [], repairs: [], finalStatus: null,
    totalDurationMs: 0, totalErrors: 0,
  });

  // Auto-scroll log box
  useEffect(() => {
    if (logBoxRef.current) logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
  }, [valState.logs]);

  const stageMap: Record<string, Stage> = {};
  if (run?.stages) for (const s of run.stages) stageMap[s.name] = s;

  const runStage = useCallback(async (stageName: string) => {
    setRunningStage(stageName);
    setStreamText((p) => ({ ...p, [stageName]: '' }));
    try {
      const res = await fetch(`/api/runs/${runId}/stages/${stageName}/run`, { method: 'POST' });
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = dec.decode(value);
        const lines = text.split('\n');
        for (const line of lines) {
          if (line.startsWith('data:')) {
            try {
              const d = JSON.parse(line.slice(5));
              if (d.text !== undefined) {
                setStreamText((p) => ({ ...p, [stageName]: (p[stageName] ?? '') + d.text }));
              }
            } catch {}
          }
          if (line.startsWith('event: done') || line.startsWith('event: error')) {
            setRunningStage(null);
            qc.invalidateQueries({ queryKey: ['run', runId] });
          }
        }
      }
    } finally {
      setRunningStage(null);
      qc.invalidateQueries({ queryKey: ['run', runId] });
    }
  }, [runId, qc]);

  const runValidation = useCallback(async () => {
    setValState({ running: true, logs: [], currentStep: null, steps: [], repairs: [], finalStatus: null, totalDurationMs: 0, totalErrors: 0 });
    try {
      const res = await fetch(`/api/runs/${runId}/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skipRuntime: true }),
      });
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split('\n\n');
        buf = parts.pop() ?? '';
        for (const part of parts) {
          const lines = part.split('\n');
          let event = 'message';
          let dataStr = '';
          for (const l of lines) {
            if (l.startsWith('event: ')) event = l.slice(7).trim();
            if (l.startsWith('data: ')) dataStr = l.slice(6).trim();
          }
          if (!dataStr) continue;
          try {
            const d = JSON.parse(dataStr);
            if (event === 'validation_log') {
              const msg = typeof d.message === 'string' ? d.message : JSON.stringify(d.message);
              setValState((p) => ({ ...p, logs: [...p.logs.slice(-300), msg] }));
            } else if (event === 'validation_step_start') {
              setValState((p) => ({ ...p, currentStep: String(d.stage) }));
            } else if (event === 'validation_step_done') {
              setValState((p) => {
                const steps = [...p.steps.filter((s) => s.name !== d.stage), {
                  name: String(d.stage), label: String(d.stage),
                  status: String(d.status), durationMs: Number(d.durationMs),
                  errorCount: Number(d.errorCount),
                }];
                return { ...p, steps, currentStep: null };
              });
            } else if (event === 'done') {
              const rh: RepairEntry[] = (d.repairHistory ?? []).map((r: RepairEntry) => r);
              setValState((p) => ({
                ...p,
                running: false,
                finalStatus: d.success ? 'pass' : 'fail',
                repairs: rh,
                totalDurationMs: d.finalReport?.totalDurationMs ?? 0,
                totalErrors: d.finalReport?.totalErrors ?? 0,
                steps: (d.finalReport?.steps ?? []).map((s: ValStep) => s),
              }));
              refetchValidation();
            } else if (event === 'error') {
              setValState((p) => ({ ...p, running: false, finalStatus: 'fail',
                logs: [...p.logs, `ERROR: ${d.message}`] }));
            }
          } catch {}
        }
      }
    } catch (err) {
      setValState((p) => ({ ...p, running: false, finalStatus: 'fail',
        logs: [...p.logs, `Network error: ${String(err)}`] }));
    }
  }, [runId, refetchValidation]);

  const sendChat = useCallback(async () => {
    if (!chatMsg.trim() || chatLoading) return;
    setChatLoading(true); setChatStream('');
    const msg = chatMsg; setChatMsg('');
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msg, runId }),
      });
      const reader = res.body!.getReader(); const dec = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = dec.decode(value);
        for (const line of text.split('\n')) {
          if (line.startsWith('data:')) {
            try { const d = JSON.parse(line.slice(5)); if (d.text) setChatStream((p) => p + d.text); } catch {}
          }
        }
      }
    } finally {
      setChatLoading(false);
      refetchChat();
    }
  }, [chatMsg, chatLoading, runId, refetchChat]);

  const doMemorySearch = async () => {
    if (!memorySearch) { setMemoryResults(null); return; }
    const r = await api.searchMemory(runId, memorySearch);
    setMemoryResults(r);
  };

  if (!run) return <div className="text-gray-500">Loading...</div>;

  const STEP_ORDER = ['install', 'typecheck', 'lint', 'build', 'test', 'runtime'];

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">{run.name}</h1>
          <p className="text-gray-400 text-sm mt-1">{run.description}</p>
        </div>
        <a href={`/api/runs/${runId}/export/zip`} className="btn-primary">
          <Download className="w-4 h-4" /> Download ZIP
        </a>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-800 pb-0">
        {[
          { id: 'pipeline',   label: 'Pipeline',   icon: <Zap className="w-3.5 h-3.5" /> },
          { id: 'validation', label: 'Validate',   icon: <ShieldCheck className="w-3.5 h-3.5" /> },
          { id: 'memory',     label: 'Memory',     icon: <Brain className="w-3.5 h-3.5" /> },
          { id: 'analytics',  label: 'Analytics',  icon: <BarChart3 className="w-3.5 h-3.5" /> },
          { id: 'chat',       label: 'Chat',       icon: <MessageSquare className="w-3.5 h-3.5" /> },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px ${
              activeTab === tab.id
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-gray-500 hover:text-gray-300'
            }`}
          >
            {tab.icon} {tab.label}
          </button>
        ))}
      </div>

      {/* ── Pipeline Tab ──────────────────────────────────────────────────── */}
      {activeTab === 'pipeline' && (
        <div className="space-y-3">
          {STAGES.map((sName) => {
            const stage = stageMap[sName];
            const status = stage?.status ?? 'pending';
            const isExpanded = expandedStage === sName;
            const streamContent = streamText[sName];
            const displayContent = streamContent || stage?.output;
            return (
              <div key={sName} className={`card border ${statusColor(status)}`}>
                <div className="flex items-center gap-3 p-4 cursor-pointer"
                  onClick={() => setExpandedStage(isExpanded ? null : sName)}>
                  <span className="font-mono text-xs text-gray-500 w-6">{STAGES.indexOf(sName) + 1}</span>
                  <span className="font-medium text-white">{STAGE_LABELS[sName]}</span>
                  <span className={`stage-badge ml-auto ${statusColor(status)}`}>{status}</span>
                  {stage?.retrievalStats && (
                    <span className="text-xs text-gray-500">{stage.retrievalStats.retrieved} ctx</span>
                  )}
                  <button className="btn-primary text-xs ml-2"
                    onClick={(e) => { e.stopPropagation(); runStage(sName); }}
                    disabled={runningStage !== null}>
                    <Play className="w-3 h-3" />
                    {runningStage === sName ? 'Running...' : status === 'completed' ? 'Re-run' : 'Run'}
                  </button>
                  {isExpanded ? <ChevronDown className="w-4 h-4 text-gray-500" /> : <ChevronRight className="w-4 h-4 text-gray-500" />}
                </div>
                {isExpanded && displayContent && (
                  <div className="px-4 pb-4 border-t border-gray-800">
                    {stage?.contextSources && stage.contextSources.length > 0 && (
                      <div className="text-xs text-gray-500 py-2 flex flex-wrap gap-1">
                        <Brain className="w-3 h-3 mr-1" />
                        Context from: {stage.contextSources.map((s) => (
                          <span key={s} className="bg-gray-800 px-1.5 py-0.5 rounded">{s}</span>
                        ))}
                      </div>
                    )}
                    <pre className="sse-stream text-gray-300 bg-gray-950 rounded-lg p-4 mt-2 overflow-auto max-h-96">
                      {displayContent}
                    </pre>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ── Validation Tab ────────────────────────────────────────────────── */}
      {activeTab === 'validation' && (
        <div className="space-y-4">
          {/* Header + Run button */}
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-white">Execution Validation</h2>
              <p className="text-sm text-gray-400 mt-0.5">
                Installs deps, typechecks, lints, builds, runs tests — auto-repairs up to 3×
              </p>
            </div>
            <button
              className="btn-primary"
              onClick={runValidation}
              disabled={valState.running}
            >
              <ShieldCheck className="w-4 h-4" />
              {valState.running ? 'Validating...' : 'Run Validation'}
            </button>
          </div>

          {/* Final status banner */}
          {valState.finalStatus && (
            <div className={`rounded-xl border p-4 flex items-center gap-3 ${
              valState.finalStatus === 'pass'
                ? 'bg-green-900/30 border-green-800 text-green-300'
                : 'bg-red-900/30 border-red-800 text-red-300'
            }`}>
              {valState.finalStatus === 'pass'
                ? <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
                : <XCircle className="w-5 h-5 flex-shrink-0" />}
              <div>
                <div className="font-semibold">
                  {valState.finalStatus === 'pass' ? 'All checks passed' : 'Validation failed'}
                </div>
                <div className="text-sm opacity-80">
                  {valState.totalDurationMs > 0 && `${(valState.totalDurationMs / 1000).toFixed(1)}s`}
                  {valState.totalErrors > 0 && ` · ${valState.totalErrors} error(s) remaining`}
                  {valState.repairs.length > 0 && ` · ${valState.repairs.length} auto-repair(s)`}
                </div>
              </div>
            </div>
          )}

          {/* Step-by-step progress */}
          {(valState.steps.length > 0 || valState.running) && (
            <div className="card p-4">
              <h3 className="text-sm font-medium text-gray-400 mb-3">Validation Steps</h3>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {STEP_ORDER.map((stepName) => {
                  const step = valState.steps.find((s) => s.name === stepName);
                  const isCurrent = valState.currentStep === stepName;
                  const stepStatus = isCurrent ? 'running' : step?.status ?? 'pending';
                  return (
                    <div key={stepName}
                      className={`rounded-lg border p-2.5 text-center transition-all ${statusColor(stepStatus)}`}>
                      <div className="flex justify-center mb-1">
                        <StepIcon status={stepStatus} />
                      </div>
                      <div className="text-xs font-medium capitalize">{stepName}</div>
                      {step?.durationMs ? (
                        <div className="text-xs opacity-60 mt-0.5">{step.durationMs}ms</div>
                      ) : null}
                      {step?.errorCount ? (
                        <div className="text-xs text-red-400 mt-0.5">{step.errorCount} err</div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Repair attempts */}
          {valState.repairs.length > 0 && (
            <div className="card p-4">
              <h3 className="text-sm font-medium text-gray-400 mb-3 flex items-center gap-2">
                <Wrench className="w-4 h-4 text-amber-400" /> Auto-Repair History
              </h3>
              <div className="space-y-2">
                {valState.repairs.map((r) => (
                  <div key={r.attempt} className="bg-amber-900/20 border border-amber-800/50 rounded-lg p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm font-medium text-amber-300">Repair #{r.attempt}</span>
                      <span className="text-xs text-gray-400">{r.durationMs}ms</span>
                    </div>
                    <div className="text-xs text-gray-400">
                      {r.errorCount} error(s) found · {r.patchedFiles.length} file(s) patched
                    </div>
                    {r.patchedFiles.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {r.patchedFiles.map((f) => (
                          <span key={f} className="font-mono text-xs bg-gray-800 text-gray-300 px-1.5 py-0.5 rounded">
                            {f}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live log console */}
          {(valState.logs.length > 0 || valState.running) && (
            <div className="card">
              <div className="flex items-center gap-2 px-4 py-2.5 border-b border-gray-800">
                <Terminal className="w-3.5 h-3.5 text-gray-500" />
                <span className="text-xs font-medium text-gray-400">Live Console</span>
                {valState.running && <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse ml-auto" />}
              </div>
              <pre
                ref={logBoxRef}
                className="sse-stream text-gray-300 bg-gray-950 text-xs p-4 overflow-auto"
                style={{ maxHeight: '400px', fontFamily: 'monospace' }}
              >
                {valState.logs.join('')}
                {valState.running && <span className="animate-pulse text-indigo-400">█</span>}
              </pre>
            </div>
          )}

          {/* No validation run yet */}
          {!valState.running && valState.finalStatus === null && (
            <div className="text-center py-16 text-gray-500">
              <ShieldCheck className="w-10 h-10 mx-auto mb-3 opacity-30" />
              <p className="text-sm">Run validation to automatically check your generated code.</p>
              <p className="text-xs mt-1 text-gray-600">
                Checks: install · typecheck · lint · build · test
              </p>
            </div>
          )}

          {/* Previous validation history from DB */}
          {validationData?.validationRuns?.length > 0 && valState.finalStatus === null && (
            <div className="card p-4">
              <h3 className="text-sm font-medium text-gray-400 mb-3">Previous Validation Runs</h3>
              <div className="space-y-2">
                {validationData.validationRuns.map((v: {
                  id: number; attempt: number; overallStatus: string;
                  totalDurationMs: number; totalErrors: number; completedAt: string;
                }) => (
                  <div key={v.id} className={`flex items-center gap-3 p-3 rounded-lg border ${statusColor(v.overallStatus)}`}>
                    <StepIcon status={v.overallStatus} />
                    <div className="flex-1">
                      <span className="text-sm font-medium">Attempt {v.attempt}</span>
                      <span className="text-xs text-gray-500 ml-2">
                        {v.totalErrors} error(s) · {v.totalDurationMs}ms
                      </span>
                    </div>
                    <span className="text-xs text-gray-500">
                      {v.completedAt ? new Date(v.completedAt).toLocaleTimeString() : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Memory Tab ────────────────────────────────────────────────────── */}
      {activeTab === 'memory' && (
        <div className="space-y-4">
          <div className="flex gap-2">
            <input
              className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500"
              placeholder="Semantic search memory (e.g. 'auth routes', 'database schema')"
              value={memorySearch} onChange={(e) => setMemorySearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && doMemorySearch()}
            />
            <button className="btn-primary" onClick={doMemorySearch}>Search</button>
            {memoryResults && <button className="btn-ghost" onClick={() => setMemoryResults(null)}>Clear</button>}
          </div>
          <div className="space-y-2">
            {(memoryResults ?? memory).map((entry) => (
              <div key={entry.id} className="card p-3">
                <div className="flex items-center gap-2 mb-1">
                  <span className="stage-badge bg-indigo-900/50 text-indigo-400">{entry.artifactType}</span>
                  {entry.stageName && <span className="stage-badge bg-gray-800 text-gray-400">{entry.stageName}</span>}
                  {entry.filePath && <span className="text-xs text-gray-500 font-mono">{entry.filePath}</span>}
                  {entry.score !== undefined && (
                    <span className="ml-auto text-xs text-gray-500">score: {entry.score.toFixed(3)}</span>
                  )}
                </div>
                <pre className="sse-stream text-gray-400 text-xs bg-gray-950 rounded p-2 max-h-32 overflow-auto">
                  {entry.content.slice(0, 400)}{entry.content.length > 400 ? '...' : ''}
                </pre>
              </div>
            ))}
            {(memoryResults ?? memory).length === 0 && (
              <div className="text-gray-500 text-sm text-center py-8">
                No memory entries yet. Run some pipeline stages first.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Analytics Tab ─────────────────────────────────────────────────── */}
      {activeTab === 'analytics' && analytics && (
        <div className="space-y-6">
          <div className="grid grid-cols-4 gap-4">
            {[
              { label: 'Total Retrieved', value: analytics.totals.totalRetrieved },
              { label: 'Prompt Tokens', value: analytics.totals.totalTokens.toLocaleString() },
              { label: 'Chunks Saved', value: analytics.totals.totalSaved },
              { label: 'Avg Retrieval', value: `${Math.round(analytics.totals.totalMs / (analytics.stages.length || 1))}ms` },
            ].map((stat) => (
              <div key={stat.label} className="card p-4 text-center">
                <div className="text-2xl font-bold text-white">{stat.value}</div>
                <div className="text-xs text-gray-500 mt-1">{stat.label}</div>
              </div>
            ))}
          </div>
          <div className="card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-800 text-gray-500 text-xs">
                  <th className="text-left p-3">Stage</th>
                  <th className="text-right p-3">Retrieved</th>
                  <th className="text-right p-3">Tokens</th>
                  <th className="text-right p-3">Saved</th>
                  <th className="text-right p-3">Hit Rate</th>
                  <th className="text-right p-3">Time</th>
                </tr>
              </thead>
              <tbody>
                {analytics.stages.map((s: {
                  stageName: string; retrievedCount: number; promptTokens: number;
                  truncationSaved: number; hitRate: number; retrievalMs: number;
                }) => (
                  <tr key={s.stageName} className="border-b border-gray-800/50">
                    <td className="p-3 font-medium text-white">{s.stageName}</td>
                    <td className="p-3 text-right text-gray-400">{s.retrievedCount}</td>
                    <td className="p-3 text-right text-gray-400">{s.promptTokens?.toLocaleString()}</td>
                    <td className="p-3 text-right text-gray-400">{s.truncationSaved}</td>
                    <td className="p-3 text-right text-gray-400">{(s.hitRate * 100).toFixed(0)}%</td>
                    <td className="p-3 text-right text-gray-400">{s.retrievalMs}ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Chat Tab ──────────────────────────────────────────────────────── */}
      {activeTab === 'chat' && (
        <div className="flex flex-col gap-4 h-[60vh]">
          <div className="flex-1 overflow-auto space-y-3 pr-1">
            {chatHistory.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[80%] rounded-xl px-4 py-2.5 text-sm ${
                  m.role === 'user' ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-200'
                }`}>
                  <pre className="sse-stream whitespace-pre-wrap">{m.content}</pre>
                </div>
              </div>
            ))}
            {chatLoading && chatStream && (
              <div className="flex justify-start">
                <div className="max-w-[80%] rounded-xl px-4 py-2.5 text-sm bg-gray-800 text-gray-200">
                  <pre className="sse-stream whitespace-pre-wrap">{chatStream}</pre>
                </div>
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <input
              className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500"
              placeholder="Ask about this project's code, architecture, or pipeline..."
              value={chatMsg} onChange={(e) => setChatMsg(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendChat()}
              disabled={chatLoading}
            />
            <button className="btn-primary" onClick={sendChat} disabled={chatLoading || !chatMsg}>
              {chatLoading ? '...' : 'Send'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
