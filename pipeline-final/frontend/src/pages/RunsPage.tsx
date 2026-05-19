import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { Plus, Trash2, ArrowRight, Cpu } from 'lucide-react';

export default function RunsPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data: runs = [], isLoading } = useQuery({ queryKey: ['runs'], queryFn: api.getRuns });
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [creating, setCreating] = useState(false);

  const create = useMutation({
    mutationFn: () => api.createRun({ name, description: desc }),
    onSuccess: (run) => { qc.invalidateQueries({ queryKey: ['runs'] }); nav(`/runs/${run.id}`); },
  });

  const del = useMutation({
    mutationFn: (id: number) => api.deleteRun(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['runs'] }),
  });

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Pipeline Runs</h1>
          <p className="text-gray-400 text-sm mt-1">Each run generates a complete codebase through 13 AI stages</p>
        </div>
        <button className="btn-primary" onClick={() => setCreating(true)}>
          <Plus className="w-4 h-4" /> New Run
        </button>
      </div>

      {creating && (
        <div className="card p-6 space-y-4">
          <h2 className="font-semibold text-white">New Pipeline Run</h2>
          <input
            className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500"
            placeholder="Project name (e.g. Todo API)"
            value={name} onChange={(e) => setName(e.target.value)}
          />
          <textarea
            className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 h-32 resize-none"
            placeholder="Describe the project in detail. Include tech stack preferences, features, constraints..."
            value={desc} onChange={(e) => setDesc(e.target.value)}
          />
          <div className="flex gap-2">
            <button
              className="btn-primary"
              disabled={!name || !desc || create.isPending}
              onClick={() => create.mutate()}
            >
              {create.isPending ? 'Creating...' : 'Create & Start Pipeline'}
            </button>
            <button className="btn-ghost" onClick={() => setCreating(false)}>Cancel</button>
          </div>
        </div>
      )}

      {isLoading && <div className="text-gray-500 text-sm">Loading...</div>}

      <div className="space-y-3">
        {runs.map((run) => (
          <div key={run.id} className="card p-4 flex items-center gap-4">
            <Cpu className="w-8 h-8 text-indigo-400 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="font-medium text-white">{run.name}</div>
              <div className="text-sm text-gray-400 truncate">{run.description}</div>
              <div className="text-xs text-gray-600 mt-0.5">{new Date(run.createdAt).toLocaleString()}</div>
            </div>
            <span className={`stage-badge ${
              run.status === 'completed' ? 'bg-green-900/50 text-green-400' :
              run.status === 'error' ? 'bg-red-900/50 text-red-400' :
              'bg-gray-800 text-gray-400'
            }`}>{run.status}</span>
            <button className="btn-primary text-xs" onClick={() => nav(`/runs/${run.id}`)}>
              Open <ArrowRight className="w-3 h-3" />
            </button>
            <button className="btn-ghost text-red-400 hover:text-red-300" onClick={() => del.mutate(run.id)}>
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
        {!isLoading && runs.length === 0 && (
          <div className="text-center py-16 text-gray-500">
            No runs yet. Create your first pipeline run above.
          </div>
        )}
      </div>
    </div>
  );
}
