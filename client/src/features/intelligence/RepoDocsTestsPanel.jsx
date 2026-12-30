import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { BookOpen, Copy, FlaskConical } from 'lucide-react';
import { MarkdownView } from '../../components/common/MarkdownView.jsx';
import {
  fetchDocs,
  fetchTestSuggestions,
  generateRepoDocs,
  generateRepoTests,
} from './intelligenceSlice.js';

export function RepoDocsTestsPanel({ workspaceId, repoId, branch }) {
  const dispatch = useDispatch();
  const { docs, testSuggestions, loadingArtifact } = useSelector(
    (state) => state.intelligence
  );

  const [mode, setMode] = useState('docs');
  const [docSubType, setDocSubType] = useState('readme');
  const [docPath, setDocPath] = useState('');

  const [testTargetPath, setTestTargetPath] = useState('');
  const [framework, setFramework] = useState('auto');
  const [copiedId, setCopiedId] = useState(null);

  useEffect(() => {
    dispatch(fetchDocs({ workspaceId, repoId }));
    dispatch(fetchTestSuggestions({ workspaceId, repoId }));
  }, [dispatch, workspaceId, repoId]);

  const handleGenerateDocs = async (e) => {
    e.preventDefault();
    await dispatch(
      generateRepoDocs({
        workspaceId,
        repoId,
        branch,
        subType: docSubType,
        targetPath: docPath.trim() || undefined,
      })
    );
  };

  const handleGenerateTests = async (e) => {
    e.preventDefault();
    if (!testTargetPath.trim()) return;
    await dispatch(
      generateRepoTests({
        workspaceId,
        repoId,
        branch,
        targetPath: testTargetPath.trim(),
        framework,
      })
    );
  };

  const handleCopy = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard API unavailable in non-HTTPS contexts
    }
  };

  const activeList = mode === 'docs' ? docs : testSuggestions;

  return (
    <div className="space-y-6">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setMode('docs')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium border ${
            mode === 'docs'
              ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
              : 'border-slate-700 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          Documentation Generator
        </button>
        <button
          type="button"
          onClick={() => setMode('tests')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium border ${
            mode === 'tests'
              ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
              : 'border-slate-700 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <FlaskConical className="h-3.5 w-3.5" />
          Unit Test Suggestions
        </button>
      </div>

      {mode === 'docs' ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-base font-semibold text-white">Generate Technical Documentation</h2>
          <form onSubmit={handleGenerateDocs} className="mt-4 grid gap-3 sm:grid-cols-4">
            <select
              value={docSubType}
              onChange={(e) => setDocSubType(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              <option value="readme">README</option>
              <option value="api">API Reference</option>
              <option value="architecture">Architecture</option>
              <option value="module">Module Docs</option>
            </select>
            <input
              type="text"
              value={docPath}
              onChange={(e) => setDocPath(e.target.value)}
              placeholder="Optional path prefix (e.g. server/src/routes)"
              className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
            <button
              type="submit"
              disabled={loadingArtifact}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {loadingArtifact ? 'Generating...' : 'Generate Docs'}
            </button>
          </form>
        </section>
      ) : (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-base font-semibold text-white">Generate Unit Test Suggestions</h2>
          <form onSubmit={handleGenerateTests} className="mt-4 grid gap-3 sm:grid-cols-4">
            <input
              type="text"
              required
              value={testTargetPath}
              onChange={(e) => setTestTargetPath(e.target.value)}
              placeholder="Target file path (e.g. src/payments.js)"
              className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
            <select
              value={framework}
              onChange={(e) => setFramework(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              <option value="auto">Auto-detect Framework</option>
              <option value="jest">Jest</option>
              <option value="vitest">Vitest</option>
              <option value="mocha">Mocha</option>
              <option value="pytest">Pytest</option>
            </select>
            <button
              type="submit"
              disabled={loadingArtifact}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {loadingArtifact ? 'Generating...' : 'Suggest Tests'}
            </button>
          </form>
        </section>
      )}

      {activeList.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/30 p-8 text-center text-sm text-slate-400">
          No {mode === 'docs' ? 'documentation' : 'unit test suggestions'} generated yet.
        </div>
      ) : (
        <div className="space-y-4">
          {activeList.map((item) => (
            <article
              key={item._id}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-semibold text-white">{item.title}</h3>
                  <p className="text-xs text-slate-400 font-mono">
                    {item.subType}
                    {item.framework ? ` • ${item.framework}` : ''}
                    {item.targetPath ? ` • ${item.targetPath}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(item._id, item.contentMarkdown)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copiedId === item._id ? 'Copied' : 'Copy Markdown'}
                </button>
              </div>
              <MarkdownView content={item.contentMarkdown} />
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
