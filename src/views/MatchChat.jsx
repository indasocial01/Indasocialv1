'use client';

import Header from '@/src/components/Header';
import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import MatchChatModal, { UnreadChatBadge, useChatNotifications } from '../components/MatchChatModal';
import ProposalModal from '../components/ProposalModal';
import { loadAcceptedMatches } from '../components/loadAcceptedMatches';

export default function MatchChat({ userId, userType }) {
  const [supabase] = useState(createClient);
  const notifications = useChatNotifications();
  const unreadByMatch = notifications?.unreadByMatch;
  const unreadCount = notifications?.unreadCount;
  const [result, setResult] = useState(null);
  const [selectedMatch, setSelectedMatch] = useState(null);
  const [proposal, setProposal] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [adjustmentCreators, setAdjustmentCreators] = useState(() => new Set());

  useEffect(() => {
    if (!userId) return;
    let active = true;

    loadAcceptedMatches(supabase, userId)
      .then((matches) => {
        if (active) setResult({ matches });
      })
      .catch(() => {
        if (active) setResult({ error: true });
      });

    return () => { active = false; };
  }, [supabase, userId, attempt]);

  useEffect(() => {
    if (!userId || userType !== 'brand') return;
    let active = true;
    let latestRequest = 0;

    async function loadAdjustmentCreators() {
      const request = ++latestRequest;
      const { data, error } = await supabase
        .from('proposals')
        .select('creator_id')
        .eq('brand_id', userId)
        .eq('status', 'adjustment_requested');
      if (active && request === latestRequest && !error) {
        setAdjustmentCreators(new Set(data.map(({ creator_id }) => creator_id)));
      }
    }

    void loadAdjustmentCreators();
    window.addEventListener('focus', loadAdjustmentCreators);
    return () => {
      active = false;
      window.removeEventListener('focus', loadAdjustmentCreators);
    };
  }, [supabase, userId, userType, unreadCount, proposal, selectedMatch]);

  const conversations = (result?.matches ?? [])
    .map((match) => ({
      match,
      unread: unreadByMatch?.get(String(match.id)) ?? 0,
      needsAdjustment: userType === 'brand' && adjustmentCreators.has(match.profile.id),
    }))
    .sort((left, right) =>
      Number(right.needsAdjustment || right.unread > 0) - Number(left.needsAdjustment || left.unread > 0)
    );

  return (
    <div className="min-w-0 flex-1 text-white">
      <Header title="Chat" searchItems={conversations.map(({ match }) => ({
        label: match.profile.name,
        category: 'Conversación',
        select: () => setSelectedMatch(match),
      }))} />
      <main className="p-4 md:p-8">
        {!result && <p role="status" className="text-gray-400">Cargando conversaciones…</p>}
        {result?.error && (
          <div role="alert" className="space-y-2">
            <p className="text-red-300">No se pudieron cargar las conversaciones.</p>
            <button className="text-cyan-400" onClick={() => {
              setResult(null);
              setAttempt((previous) => previous + 1);
            }}>Reintentar</button>
          </div>
        )}
        {result?.matches?.length === 0 && (
          <p className="text-gray-400">Tus matches aceptados aparecerán aquí.</p>
        )}
        <ul className="max-w-2xl space-y-3">
          {conversations.map(({ match, unread, needsAdjustment }) => (
            <li key={match.id}>
              <button
                type="button"
                onClick={() => setSelectedMatch(match)}
                className={`flex w-full items-center gap-3 rounded-xl border bg-gray-900 p-4 text-left hover:border-cyan-500 ${unread || needsAdjustment ? 'border-cyan-500/60' : 'border-gray-800'}`}
              >
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-bold ${match.profile.color}`}>
                  {match.profile.logo}
                </span>
                <span className="min-w-0 flex-1 truncate font-semibold">{match.profile.name}</span>
                {needsAdjustment && <span className="shrink-0 text-xs text-cyan-300">Ajuste solicitado</span>}
                <MessageCircle size={20} className="shrink-0 text-cyan-400" aria-hidden="true" />
                <UnreadChatBadge count={unread} />
              </button>
            </li>
          ))}
        </ul>
        <MatchChatModal
          isOpen={Boolean(selectedMatch)}
          match={selectedMatch}
          userType={userType}
          onClose={() => setSelectedMatch(null)}
          onSendProposal={(match, adjustmentId) => setProposal({ match, adjustmentId })}
        />
        <ProposalModal
          isOpen={Boolean(proposal)}
          match={proposal?.match}
          adjustmentId={proposal?.adjustmentId}
          userType={userType}
          onClose={() => setProposal(null)}
        />
      </main>
    </div>
  );
}
