"use client";

import { useState } from "react";

const bucket = "collaboration-deliveries";
const maxVideoBytes = 50 * 1024 * 1024;
const buttonStyle = "rounded-lg border border-current px-3 py-2 text-sm font-semibold disabled:opacity-50";

export default function ProposalDelivery({ supabase, proposal, role, onChange }) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const { id, status, deliverable_path: path, deliverable_url: legacyUrl } = proposal;
  const hasVideo = path || /^https:\/\//i.test(legacyUrl ?? "");
  const creator = role === "creator";
  const submitted = ["completed", "delivered", "approved", "paid"].includes(status);

  async function advance(action) {
    if (busy) return;
    setBusy(true);
    setError("");
    let uploadedPath;

    try {
      if (action === "deliver") {
        if (!file || !/\.mp4$/i.test(file.name) || (file.type && file.type !== "video/mp4")) {
          throw new Error("Selecciona un video en formato MP4.");
        }
        if (file.size === 0 || file.size > maxVideoBytes) {
          throw new Error("El video debe pesar entre 1 byte y 50 MB.");
        }
        const target = `${id}/${crypto.randomUUID()}.mp4`;
        const { error: uploadError } = await supabase.storage.from(bucket).upload(target, file, {
          contentType: "video/mp4", upsert: false,
        });
        if (uploadError) throw uploadError;
        uploadedPath = target;
      }

      const { data, error: stateError } = await supabase.rpc("advance_collaboration", {
        p_proposal_id: id,
        p_action: action,
        ...(uploadedPath ? { p_path: uploadedPath } : {}),
      }).single();

      if (stateError) throw stateError;
      uploadedPath = undefined;
      setFile(null);
      onChange(data);
    } catch (err) {
      if (uploadedPath) {
        try {
          await supabase.storage.from(bucket).remove([uploadedPath]);
        } catch (cleanupError) {
          console.warn("No se pudo limpiar un video sin entregar.", cleanupError);
        }
      }
      setError(err.message || "Ocurrió un error al actualizar la colaboración.");
    } finally {
      setBusy(false);
    }
  }

  async function openVideo() {
    if (!path) {
      setPreview(legacyUrl);
      return;
    }

    setBusy(true);
    setError("");
    try {
      const { data, error: urlError } = await supabase.storage.from(bucket).createSignedUrl(path, 600);
      if (urlError) throw urlError;
      setPreview(data.signedUrl);
    } catch (err) {
      setError(err.message || "No se pudo abrir el video.");
    } finally {
      setBusy(false);
    }
  }

  if (!(creator && ["accepted", "in_progress"].includes(status)) && !submitted) return null;

  return (
    <div className={`space-y-2 ${creator ? "text-sky-200" : "text-purple-200"}`}>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {creator && status === "accepted" && (
        <button type="button" className={buttonStyle} disabled={busy} onClick={() => void advance("start")}>
          Iniciar colaboración
        </button>
      )}
      {creator && status === "in_progress" && (
        <form className="space-y-2" onSubmit={(event) => {
          event.preventDefault();
          void advance("deliver");
        }}>
          <label className="block text-sm">
            Video MP4 (hasta 50 MB)
            <input className="mt-2 block max-w-full text-sm" type="file" accept=".mp4,video/mp4"
              required disabled={busy} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </label>
          <button type="submit" className={buttonStyle} disabled={busy || !file}>
            {busy ? "Enviando…" : "Entregar video"}
          </button>
        </form>
      )}
      {submitted && hasVideo && (
        <button type="button" className={buttonStyle} disabled={busy} onClick={() => void openVideo()}>
          {preview ? "Recargar video" : "Ver video"}
        </button>
      )}
      {preview && (
        // La URL firmada se vuelve a generar con Recargar video.
        <video className="max-h-96 w-full rounded-lg bg-black" src={preview} controls preload="metadata" aria-label="Video del entregable" />
      )}
      {!creator && status === "completed" && hasVideo && (
        <button type="button" className={buttonStyle} disabled={busy}
          onClick={() => void advance("approve")}>
          Aprobar entrega
        </button>
      )}
      {status === "approved" && <p role="status" className="text-sm">Entrega aprobada.</p>}
    </div>
  );
}