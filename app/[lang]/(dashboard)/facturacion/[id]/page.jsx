"use client";
import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { db } from "@/lib/firebase";
import { doc, getDoc } from "firebase/firestore";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, FileText, Loader2, ShieldCheck, User, CalendarDays, Receipt, Hash, CircleDollarSign } from "lucide-react";

const formatFecha = (value) => {
  if (!value) return "-";
  const raw = String(value).trim();
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
};

const formatMoneda = (value) => {
  const numberValue = Number(value ?? 0);
  if (!Number.isFinite(numberValue)) return "-";
  return numberValue.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const formatVtoCae = (value) => {
  const raw = String(value || "").trim();
  if (!/^\d{8}$/.test(raw)) return raw || "-";
  return `${raw.slice(6, 8)}/${raw.slice(4, 6)}/${raw.slice(0, 4)}`;
};

export default function FacturaDetallePage() {
  const router = useRouter();
  const params = useParams();
  const { lang, id } = params;

  const [loading, setLoading] = useState(true);
  const [factura, setFactura] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const loadFactura = async () => {
      try {
        setLoading(true);
        setError("");
        const ref = doc(db, "facturas", id);
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          setError("No se encontró la factura solicitada.");
          return;
        }
        setFactura({ id: snap.id, ...snap.data() });
      } catch (e) {
        setError(e?.message || "Error al cargar la factura.");
      } finally {
        setLoading(false);
      }
    };
    if (id) loadFactura();
  }, [id]);

  const items = useMemo(() => (Array.isArray(factura?.items) ? factura.items : []), [factura]);

  if (loading) {
    return (
      <div className="h-[70vh] flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-indigo-600" />
      </div>
    );
  }

  if (error || !factura) {
    return (
      <div className="max-w-4xl mx-auto py-8 px-4">
        <Card className="rounded-2xl border border-red-200 bg-red-50">
          <CardContent className="py-8 text-center space-y-4">
            <p className="text-red-700 font-semibold">{error || "No se pudo cargar la factura."}</p>
            <Button onClick={() => router.push(`/${lang}/facturacion`)} variant="outline">
              Volver a Facturación
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto py-8 px-4 space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="icon" onClick={() => router.push(`/${lang}/facturacion`)}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Detalle de Factura</h1>
            <p className="text-sm text-gray-500">
              {factura.tipoComprobante || "Comprobante"} {factura.puntoVenta || "0000"}-{factura.numeroComprobante || "00000000"}
            </p>
          </div>
        </div>
        <Badge className={`${factura.estadoAFIP === "Aprobado" ? "bg-green-100 text-green-800 border-green-200" : "bg-yellow-100 text-yellow-800 border-yellow-200"} border`}>
          {factura.estadoAFIP || "Pendiente"}
        </Badge>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="rounded-2xl lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Receipt className="w-5 h-5 text-indigo-600" />
              Datos del Comprobante
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="space-y-1">
              <p className="text-gray-500 flex items-center gap-1"><FileText className="w-4 h-4" />Tipo</p>
              <p className="font-semibold text-gray-900">{factura.tipoComprobante || "-"}</p>
            </div>
            <div className="space-y-1">
              <p className="text-gray-500 flex items-center gap-1"><Hash className="w-4 h-4" />Número</p>
              <p className="font-semibold text-gray-900">{factura.puntoVenta || "0000"}-{factura.numeroComprobante || "00000000"}</p>
            </div>
            <div className="space-y-1">
              <p className="text-gray-500 flex items-center gap-1"><CalendarDays className="w-4 h-4" />Fecha de Emisión</p>
              <p className="font-semibold text-gray-900">{formatFecha(factura.fechaEmision)}</p>
            </div>
            <div className="space-y-1">
              <p className="text-gray-500">Condición de Venta</p>
              <p className="font-semibold text-gray-900">{factura.condicionVenta || "-"}</p>
            </div>
            <div className="space-y-1">
              <p className="text-gray-500 flex items-center gap-1"><ShieldCheck className="w-4 h-4" />CAE</p>
              <p className="font-semibold text-gray-900">{factura.cae || "-"}</p>
            </div>
            <div className="space-y-1">
              <p className="text-gray-500">Vencimiento CAE</p>
              <p className="font-semibold text-gray-900">{formatVtoCae(factura.vencimientoCae)}</p>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <CircleDollarSign className="w-5 h-5 text-emerald-600" />
              Montos
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span className="font-semibold">${formatMoneda(factura.montos?.subtotal)}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">Neto</span><span className="font-semibold">${formatMoneda(factura.montos?.neto)}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">IVA</span><span className="font-semibold">${formatMoneda(factura.montos?.iva)}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">Descuento</span><span className="font-semibold">${formatMoneda(factura.montos?.descuentoContado)}</span></div>
            <div className="border-t pt-3 flex justify-between text-base"><span className="font-semibold text-gray-700">Total</span><span className="font-bold text-gray-900">${formatMoneda(factura.montos?.total)}</span></div>
          </CardContent>
        </Card>
      </div>

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            <User className="w-5 h-5 text-emerald-600" />
            Datos del Receptor
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
          <div><p className="text-gray-500">Razón Social</p><p className="font-semibold text-gray-900">{factura.cliente?.razonSocial || "-"}</p></div>
          <div><p className="text-gray-500">Tipo Documento</p><p className="font-semibold text-gray-900">{factura.cliente?.tipoDocumento || "-"}</p></div>
          <div><p className="text-gray-500">Número Documento</p><p className="font-semibold text-gray-900">{factura.cliente?.numeroDocumento || "-"}</p></div>
          <div><p className="text-gray-500">Condición IVA</p><p className="font-semibold text-gray-900">{factura.cliente?.condicionIva || "-"}</p></div>
          <div className="md:col-span-2 lg:col-span-4"><p className="text-gray-500">Domicilio</p><p className="font-semibold text-gray-900">{factura.cliente?.domicilio || "-"}</p></div>
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="text-lg">Ítems Facturados</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto border rounded-xl">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th className="text-left px-4 py-3 font-semibold">Descripción</th>
                  <th className="text-right px-4 py-3 font-semibold">Cantidad</th>
                  <th className="text-right px-4 py-3 font-semibold">Precio Unit.</th>
                  <th className="text-right px-4 py-3 font-semibold">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td className="px-4 py-4 text-gray-500" colSpan={4}>Sin ítems registrados.</td>
                  </tr>
                ) : (
                  items.map((item, index) => (
                    <tr key={`${item.nombre || "item"}-${index}`} className="border-t">
                      <td className="px-4 py-3 text-gray-800">{item.nombre || "-"}</td>
                      <td className="px-4 py-3 text-right text-gray-800">{item.cantidad ?? "-"}</td>
                      <td className="px-4 py-3 text-right text-gray-800">${formatMoneda(item.precio)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-gray-900">${formatMoneda(item.subtotal)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
