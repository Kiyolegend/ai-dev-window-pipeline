import { Routes, Route, NavLink } from 'react-router-dom';
import { Cpu, Settings, MessageSquare } from 'lucide-react';
import RunsPage from './pages/RunsPage.tsx';
import RunPage from './pages/RunPage.tsx';
import SettingsPage from './pages/SettingsPage.tsx';

export default function App() {
  return (
    <div className="min-h-screen flex flex-col bg-gray-950">
      <header className="border-b border-gray-800 bg-gray-900/80 backdrop-blur sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center gap-6">
          <div className="flex items-center gap-2 font-bold text-white">
            <Cpu className="w-5 h-5 text-indigo-400" />
            <span>AI Dev Pipeline</span>
            <span className="text-xs text-indigo-400 font-mono ml-1">v3</span>
          </div>
          <nav className="flex gap-1 ml-auto">
            <NavLink to="/" end className={({ isActive }) =>
              `btn-ghost ${isActive ? 'text-white bg-white/10' : ''}`
            }>Runs</NavLink>
            <NavLink to="/settings" className={({ isActive }) =>
              `btn-ghost ${isActive ? 'text-white bg-white/10' : ''}`
            }>
              <Settings className="w-4 h-4" /> Settings
            </NavLink>
          </nav>
        </div>
      </header>
      <main className="flex-1 max-w-7xl mx-auto px-4 py-8 w-full">
        <Routes>
          <Route path="/" element={<RunsPage />} />
          <Route path="/runs/:id" element={<RunPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  );
}
