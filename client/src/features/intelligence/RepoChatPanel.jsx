import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { CheckCircle2, FileCode2, MessageSquare, Plus, Send } from 'lucide-react';
import {
  createConversation,
  fetchConversationById,
  fetchConversations,
  sendChatMessage,
} from './intelligenceSlice.js';

export function RepoChatPanel({ workspaceId, repoId, branch, onOpenFile }) {
  const dispatch = useDispatch();
  const { conversations, activeConversation, loadingChat } = useSelector(
    (state) => state.intelligence
  );

  const [prompt, setPrompt] = useState('');

  useEffect(() => {
    dispatch(fetchConversations({ workspaceId, repoId }));
  }, [dispatch, workspaceId, repoId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const text = prompt.trim();
    if (!text) return;
    setPrompt('');

    if (activeConversation?._id) {
      await dispatch(
        sendChatMessage({
          workspaceId,
          repoId,
          conversationId: activeConversation._id,
          message: text,
        })
      );
    } else {
      await dispatch(
        createConversation({
          workspaceId,
          repoId,
          branch,
          message: text,
        })
      );
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-4">
      <aside className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-3">
        <button
          type="button"
          onClick={() => dispatch({ type: 'intelligence/fetchConversationById/fulfilled', payload: null })}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500"
        >
          <Plus className="h-3.5 w-3.5" />
          New Conversation
        </button>

        <div className="space-y-1 max-h-96 overflow-y-auto">
          {conversations.length === 0 ? (
            <p className="text-xs text-slate-500 px-2 py-2">No saved chats yet.</p>
          ) : (
            conversations.map((conv) => (
              <button
                key={conv._id}
                type="button"
                onClick={() =>
                  dispatch(
                    fetchConversationById({ workspaceId, repoId, conversationId: conv._id })
                  )
                }
                className={`w-full text-left rounded-lg px-2.5 py-2 text-xs transition-colors ${
                  activeConversation?._id === conv._id
                    ? 'bg-indigo-600/20 text-indigo-200 border border-indigo-500/30'
                    : 'text-slate-300 hover:bg-slate-800/70'
                }`}
              >
                <p className="font-medium truncate">{conv.title}</p>
                <p className="text-[11px] text-slate-500">{conv.messageCount} messages</p>
              </button>
            ))
          )}
        </div>
      </aside>

      <section className="lg:col-span-3 rounded-xl border border-slate-800 bg-slate-900/60 flex flex-col min-h-[420px]">
        <div className="flex-1 p-4 space-y-4 overflow-y-auto max-h-[520px]">
          {!activeConversation ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12">
              <MessageSquare className="h-8 w-8 text-indigo-400" />
              <h3 className="mt-3 text-base font-medium text-slate-200">
                Ask Anything About This Codebase
              </h3>
              <p className="mt-1 max-w-md text-xs text-slate-400">
                Answers are grounded in indexed repository chunks and include verifiable file paths
                and line citations.
              </p>
            </div>
          ) : (
            activeConversation.messages.map((msg, idx) => (
              <div
                key={msg._id || idx}
                className={`rounded-xl p-4 text-sm ${
                  msg.role === 'user'
                    ? 'bg-indigo-600/15 border border-indigo-500/30 ml-8'
                    : 'bg-slate-950/80 border border-slate-800 mr-4 space-y-3'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  {msg.role === 'user' ? 'Developer' : 'RepoMind RAG'}
                </p>
                <p className="whitespace-pre-wrap text-slate-100 leading-relaxed">{msg.content}</p>

                {msg.retrievedEvidence?.length > 0 && (
                  <div className="pt-2 border-t border-slate-800/80 text-xs">
                    <p className="font-semibold text-emerald-300">Retrieved Evidence</p>
                    <ul className="mt-1 list-disc pl-4 text-slate-300 space-y-0.5">
                      {msg.retrievedEvidence.map((ev, i) => (
                        <li key={i}>{ev}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {msg.assumptions?.length > 0 && (
                  <div className="text-xs">
                    <p className="font-semibold text-amber-300">Assumptions / Unverified</p>
                    <ul className="mt-1 list-disc pl-4 text-slate-400 space-y-0.5">
                      {msg.assumptions.map((a, i) => (
                        <li key={i}>{a}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {msg.citations?.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {msg.citations.map((cit, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => onOpenFile?.(cit.filePath)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-mono text-indigo-300 hover:border-indigo-500"
                      >
                        <FileCode2 className="h-3.5 w-3.5" />
                        <span>
                          {cit.filePath}:{cit.startLine}-{cit.endLine}
                        </span>
                        {cit.verified && <CheckCircle2 className="h-3 w-3 text-emerald-400" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleSubmit} className="border-t border-slate-800 p-3 flex gap-2">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask about a function, module, auth flow, or dependency..."
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loadingChat}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {loadingChat ? 'Thinking...' : 'Ask'}
          </button>
        </form>
      </section>
    </div>
  );
}
