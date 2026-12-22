"use client";

import { useState } from "react";

const bucket = "collaboration-deliveries";
const maxVideoBytes = 50 * 1024 * 1024;
const buttonStyle =
  "rounded-lg border border-current px-3 py-2 text-sm font-semibold disabled:opacity-50";

export default function ProposalDelivery({
  supabase,
  proposal,
  role,
  onChange,
}) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const {
    id,
    status,
    deliverable_path: path,
    deliverable_url: legacyUrl,
  } = proposal;
  const hasVideo = path || /^https:\/\//i.test(legacyUrl ?? "");
  const creator = role === "creator";
  const submitted = ["completed", "delivered", "approved", "paid"].includes(
    status,
  );

  async function advance(action) {
    if (busy) return;
    setBusy(true);
    setError("");
    let uploadedPath;

    try {
      if (action === "deliver") {
        if (
          !file ||
          !/\.mp4$/i.test(file.name) ||
          (file.type && file.type !== "video/mp4")
        ) {
          throw new Error("Selecciona un video en formato MP4.");
        }
        if (file.size === 0 || file.size > maxVideoBytes) {
          throw new Error("El video debe pesar entre 1 byte y 50 MB.");
        }
        const target = `${id}/${crypto.randomUUID()}.mp4`;
        const { error: uploadError } = await supabase.storage
          .from(bucket)
          .upload(target, file, {
            contentType: "video/mp4",
            upsert: false,
          });
        if (uploadError) throw uploadError;
        uploadedPath = target;
      }

      const { data, error: stateError } = await supabase
        .rpc("advance_collaboration", {
          p_proposal_id: id,
          p_action: action,
          ...(uploadedPath ? { p_path: uploadedPath } : {}),
        })
        .single();

      if (stateError) throw stateError;
      uploadedPath = undefined;
      setFile(null);
      onChange(data);
    } catch (err) {
      if (uploadedPath) {
        try {
          await supabase.storage.from(bucket).remove([uploadedPath]);
        } catch (cleanupError) {
          console.warn(
            "No se pudo limpiar un video sin entregar.",
            cleanupError,
          );
        }
      }
      setError(
        err.message || "Ocurrió un error al actualizar la colaboración.",
      );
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
      const { data, error: urlError } = await supabase.storage
        .from(bucket)
        .createSignedUrl(path, 600);
      if (urlError) throw urlError;
      setPreview(data.signedUrl);
    } catch (err) {
      setError(err.message || "No se pudo abrir el video.");
    } finally {
      setBusy(false);
    }
  }

  if (!(creator && ["accepted", "in_progress"].includes(status)) && !submitted)
    return null;

  return (
    <div
      className={`space-y-2 ${creator ? "text-sky-200" : "text-purple-200"}`}
    >
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
      {creator && status === "accepted" && (
        <button
          type="button"
          className={buttonStyle}
          disabled={busy}
          onClick={() => void advance("start")}
        >
          Iniciar colaboración
        </button>
      )}
      {creator && status === "in_progress" && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void advance("deliver");
          }}
        >
          <div className="mt-5 rounded-xl border border-sky-500/20 bg-[#0b1628] p-4">
            <h4 className="font-semibold text-white">Subir entregable</h4>

            <p className="mt-1 mb-4 text-sm text-gray-400">
              Video MP4 · Máximo 50 MB
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <label
                className={`relative inline-flex items-center gap-2
                rounded-lg border border-sky-400/60 bg-sky-950/50
                px-4 py-2.5 text-sm font-semibold text-sky-200
                transition-colors hover:bg-sky-900/70
                focus-within:ring-2 focus-within:ring-sky-400
                ${busy ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
              >
                <input
                  type="file"
                  accept=".mp4,video/mp4"
                  className="sr-only"
                  required
                  disabled={busy}
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />

                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <path d="m17 8-5-5-5 5" />
                  <path d="M12 3v12" />
                </svg>

                {file ? "Cambiar archivo" : "Seleccionar archivo"}
              </label>

              <span
                className={`min-w-0 flex-1 truncate text-sm ${
                  file ? "text-emerald-400" : "text-gray-400"
                }`}
                title={file?.name}
              >
                {file ? file.name : "Ningún archivo seleccionado"}
              </span>

              <button
                type="submit"
                disabled={busy || !file}
                className="rounded-lg bg-sky-600 px-5 py-2.5
                    text-sm font-semibold text-white transition-colors
                    hover:bg-sky-500 disabled:cursor-not-allowed
                    disabled:bg-gray-700 disabled:text-gray-400"
              >
                {busy ? "Enviando…" : "Entregar video"}
              </button>
            </div>
          </div>
        </form>
      )}
      {submitted && hasVideo && (
        <button
          type="button"
          className={buttonStyle}
          disabled={busy}
          onClick={() => void openVideo()}
        >
          {preview ? "Recargar video" : "Ver video"}
        </button>
      )}
      {preview && (
        // La URL firmada se vuelve a generar con Recargar video.
        <video
          className="max-h-96 w-full rounded-lg bg-black"
          src={preview}
          controls
          preload="metadata"
          aria-label="Video del entregable"
        />
      )}
      {!creator && status === "completed" && hasVideo && (
        <button
          type="button"
          className={buttonStyle}
          disabled={busy}
          onClick={() => void advance("approve")}
        >
          Aprobar entrega
        </button>
      )}
      {status === "approved" && (
        <p role="status" className="text-sm">
          Entrega aprobada.
        </p>
      )}
    </div>
  );
}
