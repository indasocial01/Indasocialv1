"use client";
import React, { useState, useEffect } from 'react';
import { Briefcase, Send, X } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';

const ProposalModal = ({ isOpen, onClose, match, userType, adjustmentId }) => {
  const [supabase] = useState(createClient);
  const [campaigns, setCampaigns] = useState([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState('');
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);

  const [adjustments, setAdjustments] = useState([]);
  const [editing, setEditing] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');

  // Cargar campañas y solicitudes de este match.
  useEffect(() => {
    let active = true;
    const fetchBrandCampaigns = async () => {
      if (isOpen && userType === 'brand') {
        setFetching(true);
        setErrorMessage('');
        setEditing(null);
        setAdjustments([]);
        setSelectedCampaignId('');
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (user) {
            const result = await supabase
              .from('proposals')
              .select('id, offer_amount, offer_version, requested_amount, campaign:campaigns!campaign_id(title, budget, budget_currency)')
              .eq('brand_id', user.id)
              .eq('creator_id', match?.profile?.id)
              .eq('status', 'adjustment_requested')
              .order('updated_at', { ascending: false });

            if (!active) return;
            if (result.error) {
              setErrorMessage('No se pudieron cargar las solicitudes de ajuste.');
            } else {
              const pending = result.data.filter(({ campaign }) => campaign);
              setAdjustments(pending);
              const proposal = pending.find(({ id }) => id === adjustmentId);
              if (proposal) {
                setEditing({ proposal, amount: String(proposal.offer_amount ?? proposal.campaign.budget ?? '') });
              } else if (adjustmentId) {
                setErrorMessage('Esta solicitud ya no está pendiente.');
              }
            }
            
            // Quitamos el filtro estricto de 'status' para asegurarnos de que traiga TODO
            const { data, error } = await supabase
              .from('campaigns')
              .select('*')
              .eq('brand_id', user.id);
            
            if (!active) return;
            if (error) throw error;
            setCampaigns(data ?? []);
          }
        } catch (err) {
          if (active) setErrorMessage(err.message || 'No se pudieron cargar las campañas.');
        } finally {
          if (active) setFetching(false);
        }
      }
    };
    void fetchBrandCampaigns();
    return () => { active = false; };
  }, [isOpen, userType, supabase, match?.profile?.id, adjustmentId]);

  const handleAssignCampaign = async (e) => {
    e.preventDefault();
    if (!selectedCampaignId) return;
    
    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      
      if (!user || !match?.profile?.id) throw new Error('Sesión no disponible.');
      const amount = Number(campaigns.find(({ id }) => id === selectedCampaignId)?.budget);

      // Asignar directamente (crear un registro en proposals)
      const { error } = await supabase.from('proposals').insert({
        campaign_id: selectedCampaignId,
        brand_id: user.id,
        creator_id: match.profile.id,
        ...(Number.isFinite(amount) && amount > 0 ? { offer_amount: amount } : {}),
        status: 'pending' // ✅ AHORA NACE COMO PENDIENTE
      });

      if (error) throw error;

      alert('✅ ¡Campaña asignada exitosamente al Creador!');
      onClose();
    } catch (error) {
      console.error("Error al asignar campaña:", error);
      alert('Hubo un problema al asignar la campaña.');
    } finally {
      setLoading(false);
      setSelectedCampaignId('');
    }
  };

  async function resendOffer(event) {
    event.preventDefault();
    if (!editing || loading) return;

    setLoading(true);
    setErrorMessage('');
    try {
      const { error } = await supabase.rpc('negotiate_proposal', {
        p_proposal_id: editing.proposal.id,
        p_offer_version: editing.proposal.offer_version,
        p_new_amount: Number(editing.amount),
      });
      if (error) throw error;
      onClose();
    } catch (error) {
      setErrorMessage(error.message || 'No se pudo reenviar la oferta.');
    } finally {
      setLoading(false);
    }
  }

  if (!isOpen) return null;

  const currency = editing?.proposal.campaign.budget_currency === 'MXN' ? 'MXN' : 'INDT';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
      <div role="dialog" aria-modal="true" aria-labelledby="proposal-modal-title" className="bg-gray-900 border border-cyan-500/30 rounded-3xl max-w-md w-full max-h-[90dvh] overflow-y-auto shadow-2xl shadow-cyan-500/20">
        <div className="bg-gradient-to-r from-purple-600 to-pink-600 p-6 flex items-center justify-between">
          <h2 id="proposal-modal-title" className="text-xl font-bold text-white flex items-center gap-2">
            <Briefcase size={24} /> {editing ? 'Editar oferta' : 'Asignar Campaña'}
          </h2>
          <button type="button" aria-label="Cerrar propuestas" disabled={loading} onClick={onClose} className="text-white hover:bg-white/20 rounded-lg p-2 transition-all">
            <X size={20} />
          </button>
        </div>

        <div className="p-6">
          {errorMessage && <p role="alert" className="mb-3 text-sm text-red-300">{errorMessage}</p>}
          {editing ? (
            <form onSubmit={resendOffer} className="space-y-4">
              <p className="font-semibold text-white">{editing.proposal.campaign.title} · {match.profile.name}</p>
              {editing.proposal.requested_amount != null && (
                <p className="text-sm text-cyan-300">
                  Monto solicitado: {Number(editing.proposal.requested_amount).toLocaleString('es-MX')} {currency}
                </p>
              )}
              <label className="block text-sm text-gray-200">
                Nuevo monto ({currency})
                <input
                  required
                  type="number"
                  min={currency === 'MXN' ? '0.01' : '1'}
                  max="9999999999.99"
                  step={currency === 'MXN' ? '0.01' : '1'}
                  value={editing.amount}
                  onChange={(event) => setEditing({ ...editing, amount: event.target.value })}
                  disabled={loading}
                  className="mt-2 w-full rounded-lg border border-gray-600 bg-gray-800 p-3 text-white"
                />
              </label>
              <button type="submit" disabled={loading} className="w-full rounded-xl bg-purple-600 p-3 font-semibold text-white disabled:opacity-50">
                {loading ? 'Reenviando…' : 'Reenviar oferta'}
              </button>
              <button type="button" disabled={loading} onClick={() => setEditing(null)} className="text-sm text-gray-300">
                Volver a propuestas
              </button>
            </form>
          ) : (
          <>
          {adjustments.length > 0 && (
            <section className="mb-5 space-y-2">
              <h3 className="font-semibold text-white">Solicitudes de ajuste</h3>
              {adjustments.map((proposal) => (
                <button key={proposal.id} type="button" className="flex w-full justify-between gap-3 rounded-lg border border-cyan-500/40 p-3 text-sm text-cyan-300" onClick={() => {
                  setErrorMessage('');
                  setEditing({ proposal, amount: String(proposal.offer_amount ?? proposal.campaign.budget ?? '') });
                }}>
                  <span>{proposal.campaign.title}</span>
                  <span>Editar oferta</span>
                </button>
              ))}
            </section>
          )}
          <p className="text-gray-300 mb-6">
            Selecciona una de tus campañas activas para asignársela directamente a <span className="font-bold text-cyan-400">{match?.profile?.name}</span>.
          </p>

          {fetching ? (
            <div className="text-center py-6 text-cyan-400 animate-pulse">Buscando tus campañas...</div>
          ) : campaigns.length === 0 ? (
            <div className="text-center py-6 bg-gray-800 rounded-xl border border-gray-700">
              <p className="text-gray-400 mb-2">No tienes campañas creadas.</p>
              <p className="text-xs text-gray-500">Ve a la pestaña Campañas Activas para crear una primero.</p>
            </div>
          ) : (
            <form onSubmit={handleAssignCampaign} className="space-y-6">
              <div>
                <label className="block text-sm text-gray-400 mb-2 font-semibold">Elige una campaña</label>
                <div className="space-y-3 max-h-60 overflow-y-auto pr-2 custom-scrollbar">
                  {campaigns.map(camp => (
                    <label 
                      key={camp.id} 
                      className={`flex flex-col p-4 rounded-xl cursor-pointer border-2 transition-all ${selectedCampaignId === camp.id ? 'bg-cyan-500/10 border-cyan-500' : 'bg-gray-800 border-gray-700 hover:border-gray-500'}`}
                    >
                      <div className="flex items-center gap-3">
                        <input 
                          type="radio" 
                          name="campaignSelection" 
                          value={camp.id}
                          checked={selectedCampaignId === camp.id}
                          onChange={() => setSelectedCampaignId(camp.id)}
                          className="w-4 h-4 text-cyan-500 bg-gray-900 border-gray-700"
                        />
                        <span className="text-white font-bold">{camp.title}</span>
                      </div>
                      <div className="ml-7 mt-1 text-xs text-gray-400 line-clamp-1">{camp.description}</div>
                      <div className="ml-7 mt-1 text-xs font-semibold text-green-400">Presupuesto: ${camp.budget}</div>
                    </label>
                  ))}
                </div>
              </div>

              <button 
                type="submit" 
                disabled={loading || !selectedCampaignId}
                className="w-full py-4 bg-gradient-to-r from-purple-500 to-pink-600 text-white font-bold rounded-xl hover:from-purple-600 hover:to-pink-700 disabled:opacity-50 transition-all flex justify-center items-center gap-2 shadow-lg shadow-purple-500/20"
              >
                {loading ? 'Asignando...' : (
                  <><Send size={18} /> Asignar Campaña</>
                )}
              </button>
            </form>
          )}
          </>
          )}
        </div>
      </div>
    </div>
  );
};

export default ProposalModal;