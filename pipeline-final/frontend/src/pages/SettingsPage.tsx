import { useState, useEffect } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { api } from '../api/client';
import { Save, Eye, EyeOff } from 'lucide-react';

export default function SettingsPage() {
  const { data: settings, isLoading } = useQuery({ queryKey: ['settings'], queryFn: api.getSettings });
  const [form, setForm] = useState<Record<string, string>>({});
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    if (settings) setForm({ ...settings, apiKey: '' });
  }, [settings]);

  const save = useMutation({
    mutationFn: () => api.saveSettings(form),
  });

  if (isLoading) return <div className="text-gray-500">Loading...</div>;

  const field = (key: string, label: string, placeholder = '') => (
    <div>
      <label className="block text-sm font-medium text-gray-300 mb-1">{label}</label>
      <input
        className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500"
        value={form[key] ?? ''} placeholder={placeholder}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </div>
  );

  return (
    <div className="max-w-2xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-white">Settings</h1>
        <p className="text-gray-400 text-sm mt-1">Configure your AI provider and model preferences</p>
      </div>

      <div className="card p-6 space-y-5">
        <h2 className="font-semibold text-white border-b border-gray-800 pb-3">AI Provider</h2>

        <div>
          <label className="block text-sm font-medium text-gray-300 mb-1">API Key</label>
          <div className="relative">
            <input
              type={showKey ? 'text' : 'password'}
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 pr-10 text-sm text-white placeholder-gray-500"
              value={form['apiKey'] ?? ''} placeholder="Leave blank to keep current"
              onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
            />
            <button className="absolute right-3 top-2.5 text-gray-400" onClick={() => setShowKey(!showKey)}>
              {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <p className="text-xs text-gray-500 mt-1">Supports OpenAI, Groq, Ollama, OpenRouter, Azure OpenAI</p>
        </div>

        {field('baseUrl', 'Base URL', 'https://api.openai.com/v1')}
        {field('model', 'Chat Model', 'gpt-4o-mini')}
        {field('maxTokens', 'Max Tokens', '4096')}
        {field('timeoutSeconds', 'Timeout (seconds)', '120')}

        <h2 className="font-semibold text-white border-b border-gray-800 pb-3 pt-2">Embedding Provider</h2>
        {field('embeddingModel', 'Embedding Model', 'text-embedding-3-small')}
        {field('embeddingBaseUrl', 'Embedding Base URL', 'https://api.openai.com/v1')}
        <p className="text-xs text-gray-500">
          If left blank, falls back to TF-IDF local embeddings (no API key needed, lower accuracy).
        </p>

        <button
          className="btn-primary mt-2"
          onClick={() => save.mutate()}
          disabled={save.isPending}
        >
          <Save className="w-4 h-4" />
          {save.isPending ? 'Saving...' : 'Save Settings'}
        </button>
        {save.isSuccess && <p className="text-green-400 text-sm">Saved!</p>}
      </div>

      <div className="card p-6">
        <h2 className="font-semibold text-white mb-3">Supported Providers</h2>
        <div className="grid grid-cols-2 gap-2 text-sm text-gray-400">
          {[
            ['OpenAI', 'https://api.openai.com/v1'],
            ['Groq', 'https://api.groq.com/openai/v1'],
            ['OpenRouter', 'https://openrouter.ai/api/v1'],
            ['Ollama (local)', 'http://localhost:11434/v1'],
          ].map(([name, url]) => (
            <div key={name} className="bg-gray-800 rounded-lg p-2.5">
              <div className="text-white font-medium">{name}</div>
              <div className="font-mono text-xs mt-0.5 text-gray-500">{url}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
