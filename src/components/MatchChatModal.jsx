"use client";
import React, { createContext, useCallback, useContext, useState, useEffect, useId, useRef } from 'react';
import { X, Send, FileText, MessageCircle, Paperclip, Download } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { chatAttachmentAccept, chatAttachmentBucket, hasRestrictedChatContent, validateChatAttachment } from './chatModeration';

import ChatSafety from './ChatSafety';

const attachmentOnlyBody = 'Archivo adjunto';

const ChatNotificationsContext = createContext(null);

export function useChatNotifications() {
  return useContext(ChatNotificationsContext);
}

export function UnreadChatBadge({ count }) {
  if (!count) return null;

  return (
    <span className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-cyan-300 px-1.5 py-0.5 text-xs font-bold text-gray-950">
      <span aria-hidden="true">{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{count === 1 ? '1 mensaje sin leer' : `${count} mensajes sin leer`}</span>
    </span>
  );
}

export function ChatNotificationsProvider({ userId, children }) {
  const [supabase] = useState(createClient);
  const [unreadMessages, setUnreadMessages] = useState(() => new Map());
  const [matchIdsByConversation, setMatchIdsByConversation] = useState(() => new Map());
  const openConversationId = useRef(null);
  const channelId = useId();

  const openConversation = useCallback((conversationId) => {
    openConversationId.current = conversationId;
    setUnreadMessages((previous) => {
      const remaining = new Map([...previous].filter(([, id]) => id !== conversationId));
      return remaining.size === previous.size ? previous : remaining;
    });

    return () => {
      if (openConversationId.current === conversationId) openConversationId.current = null;
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const requestedConversations = new Set();

    async function loadConversationMatch(conversationId) {
      if (requestedConversations.has(conversationId)) return;
      requestedConversations.add(conversationId);

      try {
        const { data, error } = await supabase
          .from('conversations')
          .select('match_id')
          .eq('id', conversationId)
          .single();

        if (error) throw error;
        if (active) {
          setMatchIdsByConversation((previous) => new Map(previous).set(conversationId, String(data.match_id)));
        }
      } catch (error) {
        requestedConversations.delete(conversationId);
        if (active) console.warn('[Chat] No se pudo identificar la conversación con mensajes nuevos', error);
      }
    }

    const channel = supabase.channel(`chat-notifications-${userId}-${channelId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `sender_id=neq.${userId}`,
      }, ({ new: message }) => {
        if (!active || message.sender_id === userId || message.conversation_id === openConversationId.current) return;

        setUnreadMessages((previous) => {
          if (previous.has(message.id)) return previous;
          return new Map(previous).set(message.id, message.conversation_id);
        });
        void loadConversationMatch(message.conversation_id);
      })
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [supabase, userId, channelId]);

  const unreadByMatch = new Map();
  for (const conversationId of unreadMessages.values()) {
    const matchId = matchIdsByConversation.get(conversationId);
    if (matchId !== undefined) unreadByMatch.set(matchId, (unreadByMatch.get(matchId) ?? 0) + 1);
  }

  return (
    <ChatNotificationsContext.Provider value={{ unreadCount: unreadMessages.size, unreadByMatch, openConversation }}>
      {children}
    </ChatNotificationsContext.Provider>
  );
}

function mergeMessages(previous, incoming) {
  const byId = new Map(previous.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((left, right) => left.created_at.localeCompare(right.created_at));
}

function MatchChat({ onClose, match, userType, onSendProposal }) {
  const [supabase] = useState(createClient);
  const openConversation = useChatNotifications()?.openConversation;
  const [hiddenIncoming, setHiddenIncoming] = useState(false);
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [attachment, setAttachment] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [session, setSession] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [sendError, setSendError] = useState('');
  const [sending, setSending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const messagesEndRef = useRef(null);
  const attachmentInputRef = useRef(null);
  const chatInstanceId = useId();
  const matchId = match.id;
  const currentUserId = session?.userId;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    let active = true;
    let channel;
    let closeConversation;

    function reportLoadError(step, error) {
      if (!active) return;
      closeConversation?.();
      closeConversation = undefined;
      console.warn(`[Chat] Error al ${step}`, error);
      setLoadError({ step, code: error.code });
    }

    async function initialize() {
      let step = 'verificar la sesión';
      try {
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) throw authError || new Error('Missing user');
        if (!active) return;

        step = 'buscar la conversación';
        const findConversation = () => supabase
          .from('conversations').select('id').eq('match_id', matchId).maybeSingle();

        const { data: existing, error: lookupError } = await findConversation();
        if (lookupError) throw lookupError;
        if (!active) return;

        let conversation = existing;
        if (!conversation) {
          step = 'crear la conversación';
          const { data: created, error: createError } = await supabase
            .from('conversations').insert({ match_id: matchId }).select('id').single();

          if (createError?.code === '23505') {
            const { data: concurrent, error: retryError } = await findConversation();
            if (retryError || !concurrent) throw retryError || createError;
            conversation = concurrent;
          } else {
            if (createError) throw createError;
            conversation = created;
          }
        }
        if (!active) return;

        async function loadHistory() {
          const { data, error } = await supabase
            .from('messages')
            .select('*')
            .eq('conversation_id', conversation.id)
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .limit(100);

          if (!active) return;
          if (error) {
            reportLoadError('cargar los mensajes', error);
            return;
          }
          setMessages((previous) => mergeMessages(previous, data.slice().reverse()));
          setLoadError(null);
          setSession({ conversationId: conversation.id, userId: user.id });
          closeConversation ??= openConversation?.(conversation.id);
        }

        try {
          channel = supabase.channel(`chat-${conversation.id}-${chatInstanceId}-${attempt}`);
          channel
            .on('postgres_changes', {
              event: 'INSERT',
              schema: 'public',
              table: 'messages',
              filter: `conversation_id=eq.${conversation.id}`,
            }, ({ new: message }) => {
              if (active) setMessages((previous) => mergeMessages(previous, [message]));
            })
            .subscribe((status) => {
              if (active && status === 'SUBSCRIBED') {
                void loadHistory().catch((error) => reportLoadError('cargar los mensajes', error));
              }
            });
        } catch (error) {
          console.warn('[Chat] No se pudo iniciar el canal en tiempo real', error);
        }

        step = 'cargar los mensajes';
        await loadHistory();
      } catch (error) {
        reportLoadError(step, error);
      }
    }

    void initialize();
    return () => {
      active = false;
      closeConversation?.();
      if (channel) void supabase.removeChannel(channel);
    };
  }, [supabase, matchId, chatInstanceId, attempt, openConversation]);

  async function handleSendMessage(event) {
    event.preventDefault();
    const body = newMessage.trim();
    if ((!body && !attachment) || !session || loadError || sending) return;

    if (hasRestrictedChatContent(body)) {
      setSendError('El mensaje incluye datos de contacto o un enlace restringido. Edítalo para enviarlo.');
      return;
    }

    setSending(true);
    setSendError('');
    const bucket = supabase.storage.from(chatAttachmentBucket);
    let uploadedPath;
    try {
      let attachmentData;
      if (attachment) {
        const { error: validationError, extension, mime } = await validateChatAttachment(attachment);
        if (validationError) {
          setSendError(validationError);
          return;
        }

        const attachmentId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
          byte.toString(16).padStart(2, '0')).join('');
        const path = `${session.conversationId}/${currentUserId}/${attachmentId}.${extension}`;
        const { error: uploadError } = await bucket.upload(path, attachment, {
          contentType: mime,
          cacheControl: '60',
        });
        if (uploadError) {
          console.warn('[Chat] No se pudo subir el adjunto', uploadError);
          setSendError('No se pudo subir el archivo. Revisa el límite de adjuntos o inténtalo de nuevo.');
          return;
        }

        uploadedPath = path;
        attachmentData = { path, name: attachment.name, size: attachment.size };
      }

      const { data, error } = await supabase
        .from('messages')
        .insert({
          conversation_id: session.conversationId,
          sender_id: currentUserId,
          body: body || attachmentOnlyBody,
          ...(attachmentData && { attachment: attachmentData }),
        })
        .select('*')
        .single();

      if (error) throw error;

      setMessages((previous) => mergeMessages(previous, [data]));
      setNewMessage('');
      setAttachment(null);
    } catch (error) {
      console.warn('[Chat] No se pudo enviar el mensaje', error);
      setSendError('No se pudo enviar el mensaje. Inténtalo de nuevo.');
      if (uploadedPath) {
        // Storage only permits deleting the upload while no message refers to it.
        void bucket.remove([uploadedPath]).then(({ error: cleanupError }) => {
          if (cleanupError) console.warn('[Chat] No se pudo limpiar el adjunto', cleanupError);
        }, (cleanupError) => console.warn('[Chat] No se pudo limpiar el adjunto', cleanupError));
      }
    } finally {
      setSending(false);
    }
  }

  async function downloadAttachment(message) {
    const file = message.attachment;
    if (downloading || !session || typeof file?.path !== 'string') return;
    if (!file.path.startsWith(`${session.conversationId}/${message.sender_id}/`)) return;

    setDownloading(true);
    setDownloadError('');
    try {
      const { data, error } = await supabase.storage
        .from(chatAttachmentBucket)
        .createSignedUrl(file.path, 60, { download: file.name });
      if (error) throw error;
      const link = document.createElement('a');
      link.href = data.signedUrl;
      link.click();
    } catch {
      setDownloadError('No se pudo descargar el archivo. Inténtalo de nuevo.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fadeIn">
      <div role="dialog" aria-modal="true" aria-label={`Chat con ${match.profile.name}`} className="bg-gray-900 border border-cyan-500/30 rounded-3xl w-full max-w-2xl h-[600px] max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden shadow-2xl shadow-cyan-500/10">

        {/* Header del Chat */}
        <div className="p-4 border-b border-gray-800 bg-gray-900/50 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {match.profile.avatar?.startsWith('http') ? (
              <img src={match.profile.avatar} alt="" className="w-12 h-12 rounded-full object-cover border border-cyan-500/50" />
            ) : (
              <div className={`w-12 h-12 rounded-full bg-gradient-to-br ${match.profile.color} flex items-center justify-center text-xl font-bold`}>
                {match.profile.logo || match.profile.name.charAt(0)}
              </div>
            )}
            <div>
              <h3 className="text-white font-bold">{match.profile.name}</h3>
              <p className="text-cyan-400 text-xs">{match.profile.industry || match.profile.niche}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {userType === 'brand' && (
              <button
                onClick={() => onSendProposal(match)}
                className="px-4 py-2 bg-gradient-to-r from-purple-500 to-pink-500 text-white text-sm font-semibold rounded-lg flex items-center gap-2 hover:from-purple-600 hover:to-pink-600 transition-all"
              >
                <FileText size={16} />
                <span className="hidden sm:inline">Propuestas</span>
              </button>
            )}
            <button type="button" aria-label="Cerrar chat" onClick={onClose} className="p-2 text-gray-400 hover:text-white hover:bg-gray-800 rounded-full transition-all">
              <X size={24} />
            </button>
          </div>
        </div>

        <ChatSafety session={session} match={match} hidden={hiddenIncoming} onHide={setHiddenIncoming} />

        {/* Área de Mensajes */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#0a0a0a]">
          {downloadError && <p role="alert" className="text-sm text-red-300">{downloadError}</p>}
          {loadError ? (
            <div role="alert" className="space-y-2 text-red-300">
              <p>Error al {loadError.step}{loadError.code ? ` (${loadError.code})` : ''}.</p>
              <button className="text-cyan-400" onClick={() => {
                setLoadError(null);
                setSession(null);
                setAttempt((previous) => previous + 1);
              }}>Reintentar</button>
            </div>
          ) : !session ? (
            <div className="flex items-center justify-center h-full">
              <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin"></div>
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-gray-500">
              <MessageCircle size={48} className="mb-2 opacity-50" />
              <p>No hay mensajes aún.</p>
              <p className="text-sm">¡Escribe el primer mensaje para romper el hielo!</p>
            </div>
          ) : (
            messages.map((msg) => {
              const isMine = msg.sender_id === currentUserId;
              if (!isMine && hiddenIncoming) return null;
              return (
                <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[75%] rounded-2xl px-5 py-3 ${isMine
                        ? 'bg-gradient-to-br from-cyan-600 to-blue-600 text-white rounded-br-sm'
                        : 'bg-gray-800 text-gray-200 border border-gray-700 rounded-bl-sm'
                      }`}
                  >
                    {(!msg.attachment || msg.body !== attachmentOnlyBody) && (
                      <p className="break-words">{msg.body}</p>
                    )}
                    {userType === 'brand' && !isMine && msg.proposal_adjustment_id && (
                      <button type="button" onClick={() => onSendProposal(match, msg.proposal_adjustment_id)} className="mt-2 rounded-lg border border-cyan-500/50 px-3 py-1 font-semibold text-cyan-200">
                        Editar oferta
                      </button>
                    )}
                    {msg.attachment && (
                      <button
                        type="button"
                        onClick={() => void downloadAttachment(msg)}
                        disabled={downloading}
                        className="mt-1 flex w-full items-center gap-2 rounded-lg bg-black/20 p-2 text-left text-sm hover:bg-black/30 disabled:opacity-50"
                      >
                        <Download size={16} className="shrink-0" aria-hidden="true" />
                        <span className="min-w-0 break-all">Descargar {msg.attachment.name}</span>
                      </button>
                    )}
                    <span className={`text-[10px] mt-1 block ${isMine ? 'text-cyan-200 text-right' : 'text-gray-500'}`}>
                      {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input de Mensaje */}
        <form onSubmit={handleSendMessage} className="p-4 border-t border-gray-800 bg-gray-900">
          <p className="mb-2 text-xs text-gray-400">Se bloquean teléfonos, correos, usuarios con @ y enlaces de WhatsApp e Instagram.</p>
          {sendError && <p role="alert" className="mb-2 text-sm text-red-300">{sendError}</p>}
          {attachment && sending && <p role="status" className="mb-2 text-xs text-cyan-300">Enviando archivo…</p>}
          <input
            ref={attachmentInputRef}
            type="file"
            accept={chatAttachmentAccept}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) {
                setAttachment(file);
                setSendError('');
              }
            }}
          />
          {attachment && (
            <div className="mb-2 flex items-center gap-2 rounded-lg bg-gray-800 px-3 py-2 text-sm text-gray-200">
              <Paperclip size={15} className="shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{attachment.name}</span>
              <button
                type="button"
                aria-label="Quitar archivo"
                disabled={sending}
                onClick={() => { setAttachment(null); setSendError(''); }}
                className="rounded p-1 hover:bg-gray-700 disabled:opacity-50"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          )}
          <div className="relative flex items-center">
            <button
              type="button"
              aria-label="Adjuntar archivo"
              title="Adjuntar imagen, audio, video o documento (máximo 5 MB)"
              onClick={() => attachmentInputRef.current?.click()}
              disabled={!session || loadError || sending}
              className="absolute left-2 flex size-10 items-center justify-center rounded-full text-cyan-400 hover:bg-cyan-500/10 disabled:opacity-50"
            >
              <Paperclip size={20} aria-hidden="true" />
            </button>
            <input
              type="text"
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              placeholder="Escribe un mensaje..."
              aria-label="Mensaje"
              maxLength={2000}
              readOnly={sending}
              className="w-full bg-gray-800 border border-gray-700 text-white py-4 rounded-full focus:outline-none focus:border-cyan-500 px-14"
            />
            <button
              type="submit"
              aria-label="Enviar mensaje"
              disabled={(!newMessage.trim() && !attachment) || !session || loadError || sending}
              className="absolute right-2 w-10 h-10 bg-cyan-500 text-white rounded-full flex items-center justify-center hover:bg-cyan-600 disabled:opacity-50 disabled:hover:bg-cyan-500 transition-all"
            >
              <Send size={18} className="ml-1" />
            </button>
          </div>
        </form>

      </div>
    </div>
  );
}

export default function MatchChatModal({ isOpen, match, ...props }) {
  if (!isOpen || !match) return null;
  return <MatchChat key={match.id} match={match} {...props} />;
}
