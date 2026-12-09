"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { ImagePlus, Loader2, Tag, Trash2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { promotionTypes, CYBER_LOGO_URL } from "@/lib/promotions";

export default function PromotionIdentity({ campaign, onChange, user, disabled, onUploadingChange }) {
  const input = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [failedUrl, setFailedUrl] = useState("");
  const busy = uploading || disabled;
  const field = "mt-2 min-h-11 w-full rounded-xl border border-default-200 bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary";

  function changeType(type) {
    onChange({ type, name: promotionTypes[type].name, logoUrl: promotionTypes[type].logoUrl, productIds: [], selectionMode: type === "custom" ? "manual" : "automatic" });
    setError("");
  }

  async function upload(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    if (!["image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) { setError("Elegí un PNG o WebP de hasta 2 MB."); return; }
    setUploading(true); onUploadingChange(true);
    try {
      const image = await createImageBitmap(file).catch(() => { throw new Error("No se pudo leer la imagen. Elegí un PNG o WebP válido."); });
      const valid = image.width <= 4096 && image.height <= 4096;
      image.close();
      if (!valid) throw new Error("El logo no puede superar los 4096 píxeles de ancho o alto.");
      if (!user) throw new Error("Iniciá sesión para subir el logo.");
      const token = await user.getIdToken();
      const form = new FormData(); form.append("file", file);
      const response = await fetch("/api/promotions/logo", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "No se pudo subir el logo.");
      onChange({ logoUrl: result.url });
    } catch (e) { setError(e.message || "No se pudo leer la imagen."); }
    finally { setUploading(false); onUploadingChange(false); }
  }

  return <div className="space-y-5">
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="text-sm font-medium">Tipo de promoción<select aria-label="Tipo de promoción" className={field} value={campaign.type} disabled={busy} onChange={(event) => changeType(event.target.value)}>
        <option value="cyberMonday">CyberMonday</option><option value="blackFriday">Black Friday</option><option value="custom">Personalizada</option>
      </select></label>
      <label className="text-sm font-medium">Nombre de la promoción<input aria-label="Nombre de la promoción" className={field} value={campaign.name} maxLength={60} required disabled={busy} onChange={(event) => onChange({ name: event.target.value })} placeholder="Ej.: Semana Nativa" /></label>
    </div>
    <p className="text-xs leading-relaxed text-default-500">Al cambiar el tipo se ajustan el logo y la selección de productos. Se conservan las fechas y los textos; nada cambia en la tienda hasta guardar.</p>
    <div className="rounded-2xl border border-default-200 p-4">
      <p className="text-sm font-medium">Logo de la promoción</p><p className="mt-1 text-xs leading-relaxed text-default-500">Se muestra en el contador fijo y en el popup, sin recortes ni cambios de color.</p>
      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="flex min-h-28 w-full shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-default-300 bg-white p-4 sm:w-44">
          {campaign.logoUrl && failedUrl !== campaign.logoUrl ? <Image unoptimized src={campaign.logoUrl} alt={`Logo de ${campaign.name}`} width={144} height={80} className="h-20 w-36 object-contain" onError={() => setFailedUrl(campaign.logoUrl)} /> : <span className="flex max-w-full flex-col items-center gap-2 text-center text-sm font-semibold text-[#653e41]"><Tag size={22} /><span className="break-words">{campaign.name || "Tu promoción"}</span></span>}
        </div>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => input.current?.click()}>{uploading ? <Loader2 size={16} className="mr-2 animate-spin" /> : <ImagePlus size={16} className="mr-2" />}{uploading ? "Subiendo…" : campaign.logoUrl ? "Cambiar logo" : "Subir logo"}</Button>
            {campaign.logoUrl && <Button type="button" variant="outline" disabled={busy} onClick={() => { onChange({ logoUrl: "" }); setError(""); }}><Trash2 size={15} className="mr-2" />Quitar</Button>}
            {campaign.type === "cyberMonday" && campaign.logoUrl !== CYBER_LOGO_URL && <Button type="button" variant="outline" disabled={busy} onClick={() => onChange({ logoUrl: CYBER_LOGO_URL })}><RotateCcw size={15} className="mr-2" />Usar logo oficial</Button>}
          </div>
          <input ref={input} aria-label="Archivo del logo de promoción" type="file" accept="image/png,image/webp" className="sr-only" tabIndex={-1} disabled={busy} onChange={upload} />
          <p className="text-xs leading-relaxed text-default-500">PNG o WebP · Hasta 2 MB y 4096 × 4096 px. Preferentemente con fondo transparente. Sin logo se muestra el nombre de la promoción.</p>
        </div>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      {failedUrl === campaign.logoUrl && campaign.logoUrl && <p className="mt-3 text-xs text-amber-700">No se pudo cargar el logo. Se mostrará el nombre; podés subir otra imagen.</p>}
      <p className="mt-3 text-xs text-default-500">El logo subido se aplicará a la tienda al guardar los cambios. Usá únicamente marcas e imágenes que tengas autorización para publicar.</p>
    </div>
  </div>;
}
