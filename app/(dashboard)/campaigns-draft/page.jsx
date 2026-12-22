"use client";

import Header from '@/src/components/Header';
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/src/context/AuthContext";
import { createClient } from "@/utils/supabase/client";
import CampaignTimeline from "@/src/components/CampaignTimeline";
import ProposalDelivery from "@/src/components/ProposalDelivery";
import ProposalModal from "@/src/components/ProposalModal";
import { loadAcceptedMatches } from "@/src/components/loadAcceptedMatches";

const estados = {
  draft: "Borrador", active: "Publicada", cancelled: "Cancelada",
  pending: "Pendiente", adjustment_requested: "Ajuste solicitado",
  accepted: "Aceptada", in_progress: "En proceso", completed: "Entregada", approved: "Aprobada", paid: "Pagada",
  rejected: "Rechazada", withdrawn: "Retirada",
};
const estadosRetirables = ["pending", "adjustment_requested"];
const estadosEliminables = [...estadosRetirables, "rejected", "withdrawn"];
const boton = "rounded-lg border border-purple-500/40 px-3 py-2 text-sm font-semibold text-purple-200 disabled:opacity-50";

function monto(valor, moneda) {
  const numero = Number(valor ?? 0).toLocaleString("es-MX");
  return moneda === "MXN" ? `$${numero} MXN` : `${numero} INDT`;
}
function DistribucionPago({ importe, moneda }) {
  const totalCentavos = Math.round(Number(importe) * 100);
  if (moneda !== "MXN" || !Number.isFinite(totalCentavos) || totalCentavos <= 0) {
    return null;
  }

  const comisionCentavos = Math.round(totalCentavos / 5);
  const pesos = (centavos) =>
    (centavos / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN" });

  return (
    <section className="mt-3 rounded-xl border border-purple-500/30 bg-purple-950/20 p-3">
      <h4 className="mb-2 text-sm font-semibold text-purple-200">
        Distribución estimada del pago
      </h4>
      <dl className="space-y-1 text-sm">
        <div className="flex justify-between gap-4">
          <dt>Total que paga la marca</dt>
          <dd>{pesos(totalCentavos)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt>Comisión IndaSocial (20%)</dt>
          <dd>{pesos(comisionCentavos)}</dd>
        </div>
        <div className="flex justify-between gap-4 font-semibold text-purple-200">
          <dt>Para el creador, antes de impuestos</dt>
          <dd>{pesos(totalCentavos - comisionCentavos)}</dd>
        </div>
      </dl>
    </section>
  );
}

export default function CampaignsDraftPage() {
  const { currentUser } = useAuth();
  const [supabase] = useState(() => createClient());
  const [campanas, setCampanas] = useState(null);
  const [matches, setMatches] = useState([]);
  const [seleccionada, setSeleccionada] = useState(null);
  const [seguimientoId, setSeguimientoId] = useState(null);
  const [destinatarios, setDestinatarios] = useState([]);
  const [editando, setEditando] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [ocultas, setOcultas] = useState([]);
  const [verOcultas, setVerOcultas] = useState(false);
  const brandId = currentUser?.type === "brand" ? currentUser.id : null;

  const consultarCampanas = useCallback(async () => {
    const { data, error } = await supabase.from("campaigns").select(`
      id, title, description, budget, budget_currency, status, deliverables,
      proposals(id, creator_id, status, offer_amount, requested_amount, deliverable_path, deliverable_url,
        creator:profiles!proposals_creator_id_fkey(full_name))
    `).eq("brand_id", brandId).order("created_at", { ascending: false });

    if (error) throw error;
    return data;
  }, [brandId, supabase]);

  useEffect(() => {
    if (!brandId) return;
    consultarCampanas().then((data) => {
      setCampanas(data);
      try {
        const guardadas = JSON.parse(
          localStorage.getItem(`indasocial:propuestas-ocultas:${brandId}`) ?? "[]"
        );
        setOcultas(Array.isArray(guardadas) ? guardadas : []);
      } catch {
        setOcultas([]);
      }
    }).catch((err) => setError(err.message));

    loadAcceptedMatches(supabase, brandId).then(setMatches).catch((err) => setError(err.message));
    const refrescar = () => consultarCampanas().then(setCampanas).catch((err) => setError(err.message));
    window.addEventListener("focus", refrescar);
    return () => window.removeEventListener("focus", refrescar);
  }, [brandId, supabase, consultarCampanas]);

  if (!brandId) return <main className="p-8 text-white">Esta vista corresponde a las marcas.</main>;

  const campana = campanas?.find((c) => c.id === seleccionada) ?? campanas?.[0];
  const propuestas = campana?.proposals ?? [];
  const enSeguimiento = propuestas.filter((p) =>
    ["accepted", "in_progress", "completed", "approved", "paid", "pending", "adjustment_requested"].includes(p.status)
  );
  const seguimiento = enSeguimiento.find((p) => p.id === seguimientoId)
    ?? enSeguimiento.find((p) => ["accepted", "in_progress", "completed", "approved", "paid"].includes(p.status))
    ?? enSeguimiento[0];
  const estaOculta = (p) => p.status === "rejected" && ocultas.includes(p.id);
  const totalOcultas = propuestas.filter(estaOculta).length;
  const propuestasVisibles = verOcultas ? propuestas : propuestas.filter((p) => !estaOculta(p));

  function alternarPropuestaOculta(id) {
    const siguientes = ocultas.includes(id)
      ? ocultas.filter((guardado) => guardado !== id)
      : [...ocultas, id];

    setOcultas(siguientes);
    try {
      localStorage.setItem(`indasocial:propuestas-ocultas:${brandId}`, JSON.stringify(siguientes));
    } catch {
      // La preferencia sigue activa mientras la página esté abierta.
    }
  }
  const yaInvitados = new Set(propuestas.filter((p) =>
    !["rejected", "withdrawn"].includes(p.status)).map((p) => p.creator_id));
  const porEnviar = matches.filter((m) => !yaInvitados.has(m.profile.id));
  const puedeEliminar = campana && ["draft", "active", "cancelled"].includes(campana.status)
    && propuestas.every((p) => estadosEliminables.includes(p.status));

  async function gestionar(accion, extra = {}) {
    setOcupado(true);
    setError("");
    setMensaje("");
    try {
      const { data, error } = await supabase.rpc("manage_brand_campaign", {
        p_campaign_id: campana.id, p_action: accion, ...extra,
      });
      if (error) throw error;
      setDestinatarios([]);
      setMensaje({
        send: data ? `Propuestas enviadas: ${data}.` : "Los creadores seleccionados ya tienen una propuesta.",
        withdraw: "Propuesta retirada.",
        delete: "Campaña eliminada.",
      }[accion]);
      setCampanas(await consultarCampanas());
    } catch (err) {
      setError(err.message);
    } finally {
      setOcupado(false);
    }
  }

  function seleccionarCampana(id) {
    setSeleccionada(id);
    setSeguimientoId(null);
    setDestinatarios([]);
    setMensaje("");
  }

  return (
    <div className="min-w-0 flex-1 bg-[#0b0b16] text-white">
      <Header title="Gestión de campañas" searchItems={campanas?.map((c) => ({
        label: c.title,
        category: estados[c.status] ?? c.status,
        keywords: c.description,
        disabled: ocupado,
        select: () => seleccionarCampana(c.id),
      }))} />
      <main className="space-y-6 p-5 md:p-8">
        {error && <p role="alert" className="text-red-300">{error}</p>}
        {mensaje && <p role="status" className="text-emerald-300">{mensaje}</p>}
        {!campanas && !error && <p>Cargando campañas…</p>}
        {campanas?.length === 0 && <p>No tienes campañas registradas.</p>}

        {campana && <>
          {seguimiento && (
            <label className="block text-sm font-medium">
              Seguimiento de la propuesta
              <select className="ml-3 max-w-full rounded-lg border border-purple-500/40 bg-[#151526] p-2"
                value={seguimiento.id} onChange={(event) => setSeguimientoId(event.target.value)}>
                {enSeguimiento.map((p, index) => (
                  <option key={p.id} value={p.id}>
                    {p.creator?.full_name ?? matches.find((m) => m.profile.id === p.creator_id)?.profile.name ?? "Creador"}
                    {" · "}{estados[p.status] ?? p.status}{" · "}{index + 1}
                  </option>
                ))}
              </select>
            </label>
          )}
          <CampaignTimeline
            status={campana.status}
            deliverables={campana.deliverables}
            collaborationStatus={seguimiento?.status ?? null}
          />
          <div className="grid gap-6 lg:grid-cols-3">
            <section className="space-y-3">
              <h2 className="text-xl font-semibold">Mis campañas</h2>
              {campanas.map((c) => {
                const ajustes = c.proposals.filter((p) => p.status === "adjustment_requested").length;
                return (
                  <button key={c.id} type="button" disabled={ocupado} onClick={() => seleccionarCampana(c.id)} className={`w-full rounded-xl border p-4 text-left ${c.id === campana.id
                    ? "border-purple-500 bg-purple-950/40" : "border-gray-700 bg-[#151526]"}`}>
                    <span className="block font-semibold">{c.title}</span>
                    <span className="text-sm text-gray-300">
                      {estados[c.status] ?? c.status}{ajustes > 0 && ` · Ajustes: ${ajustes}`}
                    </span>
                  </button>
                );
              })}
            </section>

            <section className="min-w-0 space-y-5 rounded-2xl border border-[#34304f] bg-[#151526] p-5 lg:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-bold">{campana.title}</h2>
                  <p className="text-sm text-purple-200">Presupuesto: {monto(campana.budget, campana.budget_currency)}</p>
                </div>
                {puedeEliminar && (
                  <button type="button" disabled={ocupado} className="rounded-lg border border-red-500/40 px-3 py-2 text-sm text-red-300" onClick={() => {
                    if (window.confirm(`¿Eliminar «${campana.title}» y sus ${propuestas.length} propuestas?`)) void gestionar("delete");
                  }}>Eliminar campaña</button>
                )}
              </div>
              {campana.description && <p className="whitespace-pre-wrap text-sm text-gray-300">{campana.description}</p>}

              {campana.status === "active" && <form className="space-y-3 border-t border-gray-700 pt-4" onSubmit={(e) => {
                e.preventDefault();
                void gestionar("send", { p_creator_ids: destinatarios });
              }}>
                <h3 className="font-semibold">Enviar a creadores</h3>
                {porEnviar.length === 0 && <p className="text-sm text-gray-400">Sin matches disponibles para esta campaña.</p>}
                <div className="flex flex-wrap gap-3">
                  {porEnviar.map(({ profile }) => (
                    <label key={profile.id} className="flex items-center gap-2 rounded-lg bg-black/20 px-3 py-2 text-sm">
                      <input type="checkbox" disabled={ocupado} checked={destinatarios.includes(profile.id)} onChange={(e) => {
                        setDestinatarios(e.target.checked ? [...destinatarios, profile.id] : destinatarios.filter((id) => id !== profile.id));
                      }} />
                      {profile.name}
                    </label>
                  ))}
                </div>
                {destinatarios.length > 0 && (
                  <DistribucionPago importe={campana.budget} moneda={campana.budget_currency} />
                )}
                <button type="submit" disabled={ocupado || !destinatarios.length} className={boton}>Enviar propuesta</button>
              </form>}

              <div className="space-y-3 border-t border-gray-700 pt-4">
                <h3 className="font-semibold">Propuestas enviadas</h3>
                {totalOcultas > 0 && (
                  <button type="button" className={boton} onClick={() => setVerOcultas(!verOcultas)}>
                    {verOcultas ? "Ocultar rechazadas" : "Mostrar rechazadas ocultas"} ({totalOcultas})
                  </button>
                )}

                {propuestas.length === 0 && (
                  <p className="text-sm text-gray-400">Aún no hay propuestas.</p>
                )}
                {propuestasVisibles.map((p) => {
                  const nombre = p.creator?.full_name
                    ?? matches.find((m) => m.profile.id === p.creator_id)?.profile.name
                    ?? "Creador";
                  return (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-700 p-3">
                      <div>
                        <p className="font-semibold">{nombre}</p>
                        <p className="text-sm text-gray-300">
                          {estados[p.status] ?? p.status} · {monto(p.offer_amount ?? campana.budget, campana.budget_currency)}
                        </p>
                        {p.status === "adjustment_requested" && p.requested_amount != null &&
                          <p className="text-sm text-purple-200">Solicitó {monto(p.requested_amount, campana.budget_currency)}</p>}
                          {!["rejected", "withdrawn"].includes(p.status) && (
                            <DistribucionPago
                              importe={p.offer_amount ?? campana.budget}
                              moneda={campana.budget_currency}
                            />
                          )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {p.status === "rejected" && (
                          <button
                            type="button"
                            className={boton}
                            onClick={() => alternarPropuestaOculta(p.id)}
                          >
                            {estaOculta(p) ? "Volver a mostrar" : "Ocultar"}
                          </button>
                        )}
                        {p.status === "adjustment_requested" && (
                          <button type="button" disabled={ocupado} className={boton} onClick={() =>
                            setEditando({ id: p.id, profile: { id: p.creator_id, name: nombre } })}>Editar oferta</button>
                        )}
                        <ProposalDelivery
                          supabase={supabase}
                          role="brand"
                          proposal={p}
                          onChange={(cambios) => {
                            setSeguimientoId(p.id);
                            setCampanas((anterior) => anterior.map((c) => c.id === campana.id
                              ? { ...c, proposals: c.proposals.map((propuesta) =>
                                  propuesta.id === p.id ? { ...propuesta, ...cambios } : propuesta) }
                              : c));
                          }}
                        />
                        {estadosRetirables.includes(p.status) && (
                          <button type="button" disabled={ocupado} className="px-2 text-sm text-red-300" onClick={() => {
                            if (window.confirm(`¿Retirar la propuesta para ${nombre}?`)) void gestionar("withdraw", { p_proposal_id: p.id });
                          }}>Retirar</button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </>}

        <ProposalModal
          isOpen={Boolean(editando)}
          userType="brand"
          match={editando}
          adjustmentId={editando?.id}
          onClose={() => {
            setEditando(null);
            consultarCampanas().then(setCampanas).catch((err) => setError(err.message));
          }}
        />
      </main>
    </div>
  );
}