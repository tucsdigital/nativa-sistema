"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { ArrowDown, ArrowUp, ArrowUpRight, Check, Eye, Loader2, Save, Sparkles, Tag, Timer } from "lucide-react";
import { useAuth } from "@/provider/auth.provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createPromotionDraft, defaultPromotion, normalizePromotion, validatePromotion, isPromotionProduct } from "@/lib/promotions";
import CampaignDatePicker from "@/components/campaign/campaign-date-picker";
import PromotionLifecycle, { PromotionDraftNotice } from "@/components/campaign/campaign-lifecycle";
import PromotionIdentity from "@/components/campaign/promotion-identity";
import previewStyles from "@/components/campaign/campaign-preview.module.css";
import { parsePaymentDiscountPct, resolveProductPricing } from "@/lib/product-pricing";

const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 2 });
const fieldClass = "mt-2 w-full rounded-xl border border-default-200 bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary";

function CatalogImage({ src, alt, className, width = 240, height = 150 }) {
  const fallback = "/images/projects/project-placeholder.jpg";
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return <Image unoptimized src={failed || !src ? fallback : src} alt={alt} width={width} height={height} className={className} onError={() => setFailed(true)} />;
}

function Preview({ campaign, products, now }) {
  const transferPct = parsePaymentDiscountPct(process.env.NEXT_PUBLIC_TRANSFERENCIA_DESCUENTO_PCT);
  const paymentPrice = (price, pct) => Math.round((price - Math.round(price * pct * 100) / 100) * 100) / 100;
  const [failedLogo, setFailedLogo] = useState("");
  const seconds = Math.max(0, Math.ceil((Date.parse(campaign.endsAt) - now) / 1000)) || 0;
  const values = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];

  return (
    <div className={previewStyles.preview}>
      <div className={previewStyles.header}>
        {campaign.logoUrl && failedLogo !== campaign.logoUrl ? <Image unoptimized src={campaign.logoUrl} alt={campaign.name} width={66} height={44} className={previewStyles.logo} onError={() => setFailedLogo(campaign.logoUrl)} /> : <span className={previewStyles.promotionName}><Tag size={18} />{campaign.name}</span>}
        {campaign.extended && <p className={previewStyles.status}>¡EXTENDIMOS LAS OFERTAS!</p>}
      </div>
      <h2 className={previewStyles.title}>{campaign.title}</h2>
      <div className={previewStyles.products} data-count={Math.min(products.length, campaign.maxProducts, 3)}>
        {products.slice(0, Math.min(campaign.maxProducts, 3)).map((p) => (
          <div key={p.id} className={previewStyles.product}>
            <CatalogImage src={p.image} alt={p.name} className={previewStyles.productImage} />
            <div className={previewStyles.productInfo}>
              <p>{p.name}</p>
              {p.price < p.originalPrice && <div className={previewStyles.originalRow}><del className={previewStyles.originalPrice}>{money.format(p.originalPrice)}</del><span className={previewStyles.productDiscount}>−{Math.round((1 - p.price / p.originalPrice) * 10000) / 100}% producto</span></div>}
              <strong>{money.format(p.price)} <small>/{p.unit || "c/u"}</small></strong>
              {transferPct > 0 && <div className={previewStyles.transfer}><span>−{transferPct * 100}% {p.price < p.originalPrice ? "adicional " : ""}por transferencia</span><b>{money.format(paymentPrice(p.price, transferPct))}</b></div>}
            </div>
          </div>
        ))}
      </div>
      {!products.length && <p className={previewStyles.description}>Las miniaturas aparecerán cuando haya productos elegibles.</p>}
      <div className={previewStyles.timerPanel}>
        <p className={previewStyles.timerLabel}><Timer size={12} /> Termina en</p>
        <div className={previewStyles.countdown}>
          {values.map((value, i) => (
            <div key={i}><span className={previewStyles.digits}>{String(value).padStart(2, "0")}</span><span className={previewStyles.unit}>{["Días", "Horas", "Min", "Seg"][i]}</span></div>
          ))}
        </div>
      </div>
      {campaign.terms && <details className={previewStyles.conditions}><summary>Condiciones de la promoción</summary><p className={previewStyles.terms}>{campaign.terms}</p></details>}
      <div className={previewStyles.cta}>{campaign.buttonText}<ArrowUpRight size={18} /></div>
    </div>
  );
}

export default function PromotionsPage() {
  const { user } = useAuth();
  const [campaign, setCampaign] = useState(defaultPromotion);
  const [logoUploading, setLogoUploading] = useState(false);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [now, setNow] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [previousCampaign, setPreviousCampaign] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const [configRes, productsRes] = await Promise.all([
          fetch("/api/settings/promotions", { cache: "no-store", signal: controller.signal }),
          fetch("/api/precios?all=1", { cache: "no-store", signal: controller.signal }),
        ]);
        if (!configRes.ok || !productsRes.ok) throw new Error("No se pudo cargar la configuración o el catálogo. Recargá la página antes de editar.");
        const [config, catalog] = await Promise.all([configRes.json(), productsRes.json()]);
        setCampaign(normalizePromotion(config.campaign));
        setProducts((catalog.items || []).map((item) => {
          const p = item.producto || item;
          const images = p.imagenes || p.images || [];
          const pricing = resolveProductPricing(item);
          return { id: String(p.id || item.id), name: p.nombre || p.descripcion || "Sin nombre", code: p.codigo || "", active: p.estadoTienda === "Activo", cyberMonday: p.cyberMonday === true, blackFriday: p.blackFriday === true, stock: Number(p.stockDisponible ?? p.stock ?? 0), price: pricing.finalPrice, originalPrice: pricing.price, unit: p.unidad || p.unidadMedida || item.pricing?.unidad || "c/u", image: typeof images[0] === "string" ? images[0] : images[0]?.url || p.srcUrl || "" };
        }).filter((p) => p.active).sort((a, b) => a.id.localeCompare(b.id)));
        setLoading(false);
      } catch (e) { if (!controller.signal.aborted) setError(e.message); }
    }
    void load();
    const timer = setInterval(() => setNow(Date.now()), 1000);
    setNow(Date.now());
    return () => { controller.abort(); clearInterval(timer); };
  }, []);

  useEffect(() => {
    const warn = (event) => { if (dirty) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (key, value) => { setCampaign((prev) => ({ ...prev, [key]: value })); setDirty(true); setMessage(""); };
  const updateIdentity = (patch) => { setCampaign((prev) => ({ ...prev, ...patch })); setDirty(true); setMessage(""); };
  const createNewCampaign = () => {
    setPreviousCampaign({ campaign, dirty });
    setCampaign(createPromotionDraft(campaign));
    setDirty(true);
    setError("");
    setMessage("");
  };
  const discardNewCampaign = () => {
    if (!previousCampaign) return;
    setCampaign(previousCampaign.campaign);
    setDirty(previousCampaign.dirty);
    setPreviousCampaign(null);
    setError("");
    setMessage("");
  };
  const campaignProducts = useMemo(() => products.filter((p) => isPromotionProduct(campaign, p)), [products, campaign]);
  const eligible = campaignProducts.filter((p) => p.stock > 0);
  const selected = campaign.selectionMode === "manual" ? campaign.productIds.map((id) => eligible.find((p) => p.id === id)).filter(Boolean) : eligible;
  const filtered = useMemo(() => campaignProducts.filter((p) => `${p.name} ${p.code}`.toLowerCase().includes(search.toLowerCase())), [campaignProducts, search]);
  const isScheduled = campaign.enabled && Date.parse(campaign.startsAt) > now;
  const isLive = campaign.enabled && Date.parse(campaign.startsAt) <= now && Date.parse(campaign.endsAt) > now;
  const status = previousCampaign ? "Nueva promoción · Sin guardar" : isScheduled ? "Programada" : isLive ? "En curso" : campaign.enabled ? "Finalizada" : "Desactivada";
  const move = (index, direction) => {
    const ids = [...campaign.productIds];
    [ids[index], ids[index + direction]] = [ids[index + direction], ids[index]];
    update("productIds", ids);
  };

  async function save(event) {
    event.preventDefault();
    setError(""); setMessage("");
    if (logoUploading) return;
    const normalized = normalizePromotion(campaign);
    const validation = validatePromotion(normalized);
    if (validation) { setError(validation); return; }
    if (normalized.enabled && !selected.length) { setError("No hay productos de esta promoción con stock para mostrar."); return; }
    setSaving(true);
    try {
      if (!user) throw new Error("Iniciá sesión para guardar.");
      const token = await user.getIdToken();
      const response = await fetch("/api/settings/promotions", { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(normalized) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "No se pudo guardar.");
      setCampaign(result.campaign); setDirty(false); setPreviousCampaign(null);
      setMessage("Configuración guardada. La tienda se actualiza en un máximo de 60 segundos.");
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  }

  if (loading) return <div className="p-8" role="status">{error || "Cargando promociones…"}</div>;

  return <form onSubmit={save} className="mx-auto max-w-7xl space-y-6 pb-12">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary"><Sparkles size={14} /> Marketing / Tienda online</p>
        <h1 className="text-3xl font-bold tracking-tight">Promociones</h1>
        <p className="mt-2 text-sm text-default-500">CyberMonday, Black Friday y promociones a tu medida. Una promoción publicada a la vez.</p>
      </div>
      <div data-promotion-actions className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <PromotionLifecycle isDraft={Boolean(previousCampaign)} onCreate={createNewCampaign} onDiscard={discardNewCampaign} disabled={saving || logoUploading} />
        <Button type="button" variant="outline" className="min-h-11" onClick={() => setPreviewOpen(true)}><Eye size={16} className="mr-2" /> Vista previa</Button>
        <Button type="submit" className="min-h-11" disabled={saving || logoUploading || !dirty}>{saving ? <Loader2 size={16} className="mr-2 animate-spin" /> : <Save size={16} className="mr-2" />}{saving ? "Guardando…" : "Guardar cambios"}</Button>
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-default-200 bg-card p-4"><span className="flex items-center gap-2 text-sm"><span className={`h-2 w-2 rounded-full ${isLive && !previousCampaign ? "bg-green-500" : "bg-amber-500"}`} />{status}{dirty && !previousCampaign && " · Cambios sin guardar"}</span><span className="text-xs text-default-500">Horario de Argentina · UTC−03:00</span></div>
    {previousCampaign && <PromotionDraftNotice />}
    {error && <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</div>}
    {message && <div role="status" className="flex items-center gap-2 rounded-xl bg-green-50 p-4 text-sm text-green-800"><Check size={16} />{message}</div>}
    <div className="grid items-start gap-6 xl:grid-cols-[1fr_380px]"><div className="space-y-6">
      <Card><CardHeader><CardTitle>01 / Identidad de la promoción</CardTitle></CardHeader><CardContent><PromotionIdentity campaign={campaign} onChange={updateIdentity} user={user} disabled={saving} onUploadingChange={setLogoUploading} /></CardContent></Card>
      <Card><CardHeader><CardTitle>02 / Vigencia y publicación</CardTitle></CardHeader><CardContent className="space-y-5">
        <label className="flex items-center gap-3 text-sm font-semibold"><input type="checkbox" checked={campaign.enabled} onChange={(e) => update("enabled", e.target.checked)} />Activar promoción en la tienda</label>
        <div className="grid gap-5 sm:grid-cols-2">
          <CampaignDatePicker label="Inicio en Argentina" value={campaign.startsAt} onChange={(value) => update("startsAt", value)} defaultTime="00:00" required={campaign.enabled} />
          <CampaignDatePicker label="Cierre en Argentina" value={campaign.endsAt} onChange={(value) => update("endsAt", value)} defaultTime="23:59" min={campaign.startsAt} required={campaign.enabled} />
        </div>
        <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={campaign.extended} onChange={(e) => update("extended", e.target.checked)} />Mostrar “¡Extendimos las ofertas!”</label>
        <p className="rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">Para extender las ofertas, cambiá el cierre y guardá. Esto modifica la comunicación y el contador, no los descuentos del catálogo: verificá su vigencia en Precios.</p>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>03 / Mensaje de la promoción</CardTitle></CardHeader><CardContent className="space-y-4">
        <label className="block text-sm">Título<input className={fieldClass} value={campaign.title} maxLength={100} required onChange={(e) => update("title", e.target.value)} /></label>
        <label className="block text-sm">Descripción<textarea className={fieldClass} rows={3} value={campaign.description} maxLength={240} onChange={(e) => update("description", e.target.value)} /></label>
        <label className="block text-sm">Texto del botón<input className={fieldClass} value={campaign.buttonText} maxLength={40} required onChange={(e) => update("buttonText", e.target.value)} /></label>
        <label className="block text-sm">Condiciones<textarea className={fieldClass} rows={3} value={campaign.terms} maxLength={500} onChange={(e) => update("terms", e.target.value)} /></label>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>04 / Productos del popup</CardTitle></CardHeader><CardContent className="space-y-4">
        <p className="text-sm text-default-500">{campaign.type === "custom" ? "Elegí productos activos del catálogo para tu promoción." : `Solo productos activos con la etiqueta ${campaign.type === "blackFriday" ? "Black Friday" : "Cyber Monday"}.`} Los que no tienen stock no se muestran en la tienda.</p>
        <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm">Selección<select className={fieldClass} value={campaign.selectionMode} onChange={(e) => update("selectionMode", e.target.value)}>{campaign.type !== "custom" && <option value="automatic">Automática</option>}<option value="manual">Elegir y ordenar productos</option></select></label><label className="text-sm">Productos visibles en el popup<input type="number" className={fieldClass} min={1} max={3} value={campaign.maxProducts} onChange={(e) => update("maxProducts", Number(e.target.value))} /></label></div>
        <p className="text-xs text-default-500">{campaign.type === "custom" ? "Elegí hasta 24 productos para la promoción. El popup muestra hasta 3 miniaturas; el catálogo muestra toda tu selección." : "El popup muestra hasta 3 miniaturas. La selección automática tiene un orden estable, sin rotaciones aleatorias."}</p>
        {campaign.selectionMode === "manual" && <>
          <div className="space-y-2">{campaign.productIds.map((id, i) => { const p = products.find((item) => item.id === id); return <div key={id} className="flex items-center justify-between gap-3 rounded-xl border border-default-200 p-3"><span className="min-w-0 truncate text-sm">{i + 1}. {p?.name || `Producto no disponible (${id})`}{p && p.stock <= 0 && " · Sin stock"}</span><div className="flex shrink-0 gap-2"><button type="button" aria-label="Subir producto" disabled={i === 0} className="rounded p-2 disabled:opacity-30" onClick={() => move(i, -1)}><ArrowUp size={15} /></button><button type="button" aria-label="Bajar producto" disabled={i === campaign.productIds.length - 1} className="rounded p-2 disabled:opacity-30" onClick={() => move(i, 1)}><ArrowDown size={15} /></button><button type="button" className="p-2 text-xs text-red-600" onClick={() => update("productIds", campaign.productIds.filter((value) => value !== id))}>Quitar</button></div></div>; })}</div>
          <label className="block text-sm">Buscar productos<input className={fieldClass} value={search} placeholder="Nombre o código…" onChange={(e) => setSearch(e.target.value)} /></label>
          <div className="max-h-80 space-y-2 overflow-y-auto rounded-xl border border-default-200 p-2">
            {filtered.map((p) => <label key={p.id} className="flex cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-default-100">
              <input type="checkbox" checked={campaign.productIds.includes(p.id)} disabled={!campaign.productIds.includes(p.id) && (p.stock <= 0 || campaign.productIds.length >= 24)} onChange={(e) => update("productIds", e.target.checked ? [...campaign.productIds, p.id] : campaign.productIds.filter((id) => id !== p.id))} />
              <CatalogImage src={p.image} alt="" width={44} height={44} className="h-11 w-11 rounded-lg bg-default-100 object-cover" />
              <span className="flex-1 text-xs"><strong className="block">{p.name}</strong><span className="text-default-500">{p.code} · {p.stock > 0 ? `Stock: ${p.stock}` : "Sin stock"}</span></span>
            </label>)}
            {!filtered.length && <p className="p-4 text-sm text-default-500">{campaign.type === "custom" ? "No hay coincidencias entre los productos activos del catálogo." : `No hay coincidencias. Revisá la etiqueta ${campaign.type === "blackFriday" ? "Black Friday" : "Cyber Monday"} en Productos.`}</p>}
          </div>
        </>}
        <p className="text-xs text-default-500">{selected.length} productos elegibles · {Math.min(selected.length, campaign.maxProducts)} miniaturas visibles</p>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>05 / Popup de bienvenida</CardTitle></CardHeader><CardContent className="space-y-5">
        <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={campaign.popupEnabled} onChange={(e) => update("popupEnabled", e.target.checked)} />Mostrar el modal automáticamente</label>
        <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm">Espera inicial (segundos)<input type="number" className={fieldClass} min={3} max={60} value={campaign.popupDelaySeconds} onChange={(e) => update("popupDelaySeconds", Number(e.target.value))} /></label><label className="text-sm">Volver a mostrar después de (horas)<input type="number" className={fieldClass} min={1} max={168} value={campaign.popupCooldownHours} onChange={(e) => update("popupCooldownHours", Number(e.target.value))} /></label></div>
        <p className="text-xs leading-relaxed text-default-500">Siempre se puede reabrir desde la barra. No se muestra en carrito o checkout, no interrumpe otro diálogo y reemplaza al popup de ofertas mientras la promoción está activa.</p>
      </CardContent></Card>
    </div><aside className="space-y-3 xl:sticky xl:top-6"><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-default-500"><Eye size={14} /> Vista previa móvil</p><Preview campaign={campaign} products={selected} now={now} /><p className="text-xs leading-relaxed text-default-500">Así se verá el popup en un teléfono. Los cambios se aplican al guardar.</p></aside></div>
    <Dialog open={previewOpen} onOpenChange={setPreviewOpen}><DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto"><DialogHeader><DialogTitle>Vista previa del popup en móvil</DialogTitle></DialogHeader><Preview campaign={campaign} products={selected.slice(0, 3)} now={now} /></DialogContent></Dialog>
  </form>;
}
