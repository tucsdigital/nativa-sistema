"use client";
import React, { useState, useEffect, useMemo, useCallback } from "react";
import dynamic from "next/dynamic";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  columnsPresupuestos,
  columnsVentas,
} from "../(invoice)/invoice-list/invoice-list-table/components/columns-enhanced";

const DataTableEnhanced = dynamic(
  () => import("@/components/ui/data-table-enhanced").then((m) => ({ default: m.DataTableEnhanced })),
  {
    ssr: false,
    loading: () => (
      <div className="h-64 rounded-xl bg-default-100/50 animate-pulse" aria-hidden />
    ),
  }
);
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Loader2, CheckCircle, AlertCircle, Trash2, X, AlertTriangle, Info } from "lucide-react";
import { db } from "@/lib/firebase";
import {
  collection,
  getDocs,
  addDoc,
  doc,
  updateDoc,
  increment,
  serverTimestamp,
  query,
  where,
  limit,
  orderBy,
  startAfter,
} from "firebase/firestore";
import { useRouter, useParams, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { useAuth } from "@/provider/auth.provider";
import { exportRowsWithFormatPrompt } from "@/lib/utils";
import { computeTotals, getLineDiscountInfo } from "@/lib/pricing";
import { parseNumberLoose } from "@/lib/producto-utils";

const VentasPage = () => {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const [ventasData, setVentasData] = useState([]);
  const [presupuestosData, setPresupuestosData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteMessage, setDeleteMessage] = useState("");
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [itemToDelete, setItemToDelete] = useState(null);
  const [deleteType, setDeleteType] = useState("");
  const [restoreStockOnDelete, setRestoreStockOnDelete] = useState(true);
  const [fechaDesdeVentas, setFechaDesdeVentas] = useState("");
  const [fechaHastaVentas, setFechaHastaVentas] = useState("");
  const [fechaDesdePres, setFechaDesdePres] = useState("");
  const [fechaHastaPres, setFechaHastaPres] = useState("");
  const [rangoRapidoVentas, setRangoRapidoVentas] = useState("custom");
  const [rangoRapidoPres, setRangoRapidoPres] = useState("custom");
  const router = useRouter();
  const params = useParams();
  const { lang } = params;

  const estadoPagoFiltros = useMemo(() => {
    const raw = searchParams.get("estados") || searchParams.get("estadoPago") || "";
    return raw
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter((value, index, arr) =>
        ["pagado", "pendiente", "parcial"].includes(value) && arr.indexOf(value) === index
      );
  }, [searchParams]);

  const estadoPagoFiltrosLabel = useMemo(() => {
    const labels = {
      pagado: "Pagado",
      pendiente: "Pendiente",
      parcial: "Parcial",
    };
    return estadoPagoFiltros.map((estado) => labels[estado] || estado);
  }, [estadoPagoFiltros]);

  React.useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const [ventasSnap, presupuestosSnap] = await Promise.all([
          getDocs(collection(db, "ventas")),
          getDocs(collection(db, "presupuestos")),
        ]);
        setVentasData(ventasSnap.docs.map((d) => ({ ...d.data(), id: d.id })));
        setPresupuestosData(presupuestosSnap.docs.map((d) => ({ ...d.data(), id: d.id })));
      } catch (error) {
        console.error("Error al cargar datos:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  useEffect(() => {
    const desde = searchParams.get("desde");
    const hasta = searchParams.get("hasta");
    const rango = searchParams.get("rango");

    if (desde !== null) setFechaDesdeVentas(desde);
    if (hasta !== null) setFechaHastaVentas(hasta);
    if (rango !== null) setRangoRapidoVentas(rango || "custom");

    if (desde === null && hasta === null && rango === null) {
      setFechaDesdeVentas("");
      setFechaHastaVentas("");
      setRangoRapidoVentas("custom");
    }
  }, [searchParams]);

  // Función para mostrar el diálogo de confirmación
  const showDeleteConfirmation = (id, type, itemName) => {
    setItemToDelete({ id, name: itemName });
    setDeleteType(type);
    setRestoreStockOnDelete(true);
    setShowDeleteDialog(true);
  };

  // Función para confirmar la eliminación
  const confirmDelete = async (options = {}) => {
    if (!itemToDelete || !user) {
      setShowDeleteDialog(false);
      return;
    }

    const restoreStock =
      deleteType === "venta"
        ? options.restoreStockOnDelete ?? restoreStockOnDelete
        : false;

    try {
      setDeleting(true);
      setDeleteMessage("");

      const response = await fetch('/api/delete-document', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          documentId: itemToDelete.id,
          collectionName: deleteType === 'venta' ? 'ventas' : 'presupuestos',
          userId: user.uid,
          userEmail: user.email,
          restoreStockOnDelete: restoreStock,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || `Error al eliminar ${deleteType}`);
      }

      const result = await response.json();
      
      // Actualizar la lista local
      if (deleteType === 'venta') {
        setVentasData(prev => prev.filter(v => v.id !== itemToDelete.id));
      } else {
        setPresupuestosData(prev => prev.filter(p => p.id !== itemToDelete.id));
      }
      
      setDeleteMessage(`✅ ${result.message}`);
      
      // Limpiar mensaje después de 3 segundos
      setTimeout(() => setDeleteMessage(""), 3000);

    } catch (error) {
      console.error(`Error al eliminar ${deleteType}:`, error);
      setDeleteMessage(`❌ Error: ${error.message}`);
      
      // Limpiar mensaje después de 5 segundos
      setTimeout(() => setDeleteMessage(""), 5000);
    } finally {
      setDeleting(false);
      setShowDeleteDialog(false);
      setItemToDelete(null);
      setRestoreStockOnDelete(true);
    }
  };

  // Event listeners para los botones de borrado
  useEffect(() => {
    const handleDeletePresupuestoEvent = (event) => {
      const presupuesto = presupuestosData.find(p => p.id === event.detail.id);
      if (presupuesto) {
        showDeleteConfirmation(event.detail.id, 'presupuesto', presupuesto.cliente?.nombre || 'Presupuesto');
      }
    };

    const handleDeleteVentaEvent = (event) => {
      const venta = ventasData.find(v => v.id === event.detail.id);
      if (venta) {
        showDeleteConfirmation(event.detail.id, 'venta', venta.cliente?.nombre || 'Venta');
      }
    };

    window.addEventListener('deletePresupuesto', handleDeletePresupuestoEvent);
    window.addEventListener('deleteVenta', handleDeleteVentaEvent);

    return () => {
      window.removeEventListener('deletePresupuesto', handleDeletePresupuestoEvent);
      window.removeEventListener('deleteVenta', handleDeleteVentaEvent);
    };
  }, [presupuestosData, ventasData]);

  const toDateSafe = (value) => {
    if (!value) return null;
    try {
      if (
        value &&
        typeof value === "object" &&
        "seconds" in value &&
        "nanoseconds" in value
      ) {
        const d = new Date(value.seconds * 1000);
        return isNaN(d.getTime()) ? null : d;
      }
      if (value instanceof Date) return value;
      if (typeof value === "string" && value.includes("T")) {
        const d = new Date(value);
        return isNaN(d.getTime()) ? null : d;
      }
      if (typeof value === "string" && value.match(/^\d{4}-\d{2}-\d{2}$/)) {
        const [y, m, d] = value.split("-").map(Number);
        if (!y || !m || !d) return null;
        const dt = new Date(y, m - 1, d);
        return isNaN(dt.getTime()) ? null : dt;
      }
      if (typeof value === "string") {
        const d = new Date(value);
        return isNaN(d.getTime()) ? null : d;
      }
      if (typeof value === "number") {
        const d = new Date(value);
        return isNaN(d.getTime()) ? null : d;
      }
      return null;
    } catch {
      return null;
    }
  };

  const inRange = (dateValue, from, to) => {
    if (!from && !to) return true;
    const d = toDateSafe(dateValue);
    if (!d) return false;
    const f = toDateSafe(from);
    const t = toDateSafe(to);
    if (!f || !t) return true;
    const d0 = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const f0 = new Date(f.getFullYear(), f.getMonth(), f.getDate());
    const t0 = new Date(t.getFullYear(), t.getMonth(), t.getDate(), 23, 59, 59);
    return d0 >= f0 && d0 <= t0;
  };

  const hoyISO = () => new Date().toISOString().slice(0,10);
  const primerDiaMesISO = () => {
    const d = new Date(); const r = new Date(d.getFullYear(), d.getMonth(), 1);
    return r.toISOString().slice(0,10);
  };
  const haceDiasISO = (n) => {
    const d = new Date(Date.now() - n*24*60*60*1000);
    return d.toISOString().slice(0,10);
  };
  const inicioAnioISO = () => {
    const d = new Date(); const r = new Date(d.getFullYear(), 0, 1);
    return r.toISOString().slice(0,10);
  };
  const formatFechaCsv = (value) => {
    const d = toDateSafe(value);
    if (!d) return "";
    const dd = String(d.getDate()).padStart(2,"0");
    const mm = String(d.getMonth()+1).padStart(2,"0");
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  };
  const nombreRango = (preset, desde, hasta, base) => {
    switch (preset) {
      case "hoy": return `${base}_hoy`;
      case "7d": return `${base}_ultimos_7_dias`;
      case "30d": return `${base}_ultimos_30_dias`;
      case "mes": return `${base}_este_mes`;
      case "ytd": return `${base}_anio_actual`;
      default: return `${base}_${desde || "todos"}_a_${hasta || "todos"}`;
    }
  };
  const labelRango = (preset) => {
    switch (preset) {
      case "hoy": return "Hoy";
      case "7d": return "Últimos 7 días";
      case "30d": return "Últimos 30 días";
      case "mes": return "Este mes";
      case "ytd": return "Año actual";
      default: return "Rango personalizado";
    }
  };
  const resumenRango = (preset, desde, hasta) => {
    if (preset !== "custom") return labelRango(preset);
    const d = desde ? formatFechaCsv(desde) : "todas";
    const h = hasta ? formatFechaCsv(hasta) : "todas";
    return `${d} — ${h}`;
  };
  const aplicarPreset = (preset, setDesde, setHasta) => {
    const hoy = hoyISO();
    if (preset === "hoy") { setDesde(hoy); setHasta(hoy); return; }
    if (preset === "7d") { setDesde(haceDiasISO(6)); setHasta(hoy); return; }
    if (preset === "30d") { setDesde(haceDiasISO(29)); setHasta(hoy); return; }
    if (preset === "mes") { setDesde(primerDiaMesISO()); setHasta(hoy); return; }
    if (preset === "ytd") { setDesde(inicioAnioISO()); setHasta(hoy); return; }
    // custom
    setDesde(""); setHasta("");
  };

  const calcularDescuentoExtraMonto = useCallback((items, tipo, valor) => {
    const { subtotal, descuentoTotal } = computeTotals(items || []);
    const subtotalNeto = Math.max(0, subtotal - descuentoTotal);
    const valorNum = parseNumberLoose(valor);

    if (tipo === "porcentaje") {
      return Math.max(0, Math.min(subtotalNeto, subtotalNeto * (valorNum / 100)));
    }
    if (tipo === "monto") {
      return Math.max(0, Math.min(subtotalNeto, valorNum));
    }
    return 0;
  }, []);

  const calcularResumenVentaExport = useCallback((venta) => {
    const items = Array.isArray(venta?.productos) && venta.productos.length > 0
      ? venta.productos
      : Array.isArray(venta?.items)
        ? venta.items
        : [];

    const totalesCalculados = computeTotals(items);
    const descuentoExtraTipo = venta?.descuentoExtraTipo || "none";
    const descuentoExtraValor = venta?.descuentoExtraValor ?? "";
    const descuentoExtraMontoGuardado = parseNumberLoose(venta?.descuentoExtraMonto);
    const descuentoExtraMonto = descuentoExtraMontoGuardado > 0
      ? descuentoExtraMontoGuardado
      : calcularDescuentoExtraMonto(items, descuentoExtraTipo, descuentoExtraValor);

    const descuentoTotalGuardadoRaw = venta?.descuentoTotal;
    const descuentoTotalGuardado = parseNumberLoose(descuentoTotalGuardadoRaw);
    const descuentoEfectivoGuardadoRaw = venta?.descuentoEfectivo;
    const descuentoEfectivoGuardado = parseNumberLoose(descuentoEfectivoGuardadoRaw);

    const descuentoTotal =
      descuentoTotalGuardadoRaw !== null &&
      descuentoTotalGuardadoRaw !== undefined &&
      `${descuentoTotalGuardadoRaw}`.trim() !== ""
        ? Math.max(0, descuentoTotalGuardado)
        : (totalesCalculados.descuentoTotal || 0) + Math.max(0, descuentoExtraMonto);

    const descuentoEfectivo =
      descuentoEfectivoGuardadoRaw !== null &&
      descuentoEfectivoGuardadoRaw !== undefined &&
      `${descuentoEfectivoGuardadoRaw}`.trim() !== ""
        ? Math.max(0, descuentoEfectivoGuardado)
        : 0;

    const envio = parseNumberLoose(venta?.costoEnvio);
    const totalCalculado =
      (totalesCalculados.subtotal || 0) - descuentoTotal - descuentoEfectivo + envio;
    const totalGuardadoRaw = venta?.total;
    const totalGuardado = parseNumberLoose(totalGuardadoRaw);
    const totalFinal =
      totalGuardadoRaw !== null &&
      totalGuardadoRaw !== undefined &&
      `${totalGuardadoRaw}`.trim() !== ""
        ? totalGuardado
        : totalCalculado;

    return {
      items,
      subtotalVenta: totalesCalculados.subtotal || 0,
      descuentoItems: totalesCalculados.descuentoTotal || 0,
      descuentoExtraMonto: Math.max(0, descuentoExtraMonto),
      descuentoTotal,
      descuentoEfectivo,
      totalSinEnvio: Math.max(0, totalFinal - envio),
      costoEnvio: envio,
      totalFinal,
    };
  }, [calcularDescuentoExtraMonto]);

  const generarFilasVentas = () => {
    return ventasFiltradas.flatMap((v) => {
      const fechaIso = v.fechaCreacion || v.fecha || null;
      const resumenVenta = calcularResumenVentaExport(v);
      return resumenVenta.items.map((p) => {
        const info = getLineDiscountInfo(p);
        return {
        Fecha: fechaIso ? formatFechaCsv(fechaIso) : "",
        NumeroPedido: v.numeroPedido || "",
        VentaId: v.id || "",
        EstadoPago: v.estadoPago || "pendiente",
        Cliente: v.cliente?.nombre || "",
        Vendedor: v.vendedor || "Sin asignar",
        Producto: p.nombre || p.detalle || "",
        Cantidad: p.cantidad || 0,
        PrecioUnitario: p.precio || p.precioVenta || p.valorVenta || 0,
        DescuentoPct: info.descuentoPct || 0,
        DescuentoMonto: info.descuentoMonto || 0,
        SubtotalProducto: info.subtotal || 0,
        SubtotalVenta: resumenVenta.subtotalVenta,
        DescuentoItemsVenta: resumenVenta.descuentoItems,
        DescuentoExtraVenta: resumenVenta.descuentoExtraMonto,
        DescuentoTotalVenta: resumenVenta.descuentoTotal,
        TotalVentaSinEnvio: resumenVenta.totalSinEnvio,
        CostoEnvio: resumenVenta.costoEnvio,
        TotalVentaFinal: resumenVenta.totalFinal,
        Tipo: "Venta",
      }});
    });
  };

  const generarFilasVentasResumen = () => {
    return ventasFiltradas.map((v) => {
      const fechaIso = v.fechaCreacion || v.fecha || null;
      const resumenVenta = calcularResumenVentaExport(v);
      return {
        Fecha: fechaIso ? formatFechaCsv(fechaIso) : "",
        NumeroPedido: v.numeroPedido || "",
        VentaId: v.id || "",
        EstadoPago: v.estadoPago || "pendiente",
        Cliente: v.cliente?.nombre || "",
        Vendedor: v.vendedor || "Sin asignar",
        Subtotal: resumenVenta.subtotalVenta,
        DescuentoItems: resumenVenta.descuentoItems,
        DescuentoExtra: resumenVenta.descuentoExtraMonto,
        DescuentoTotal: resumenVenta.descuentoTotal,
        TotalSinEnvio: resumenVenta.totalSinEnvio,
        CostoEnvio: resumenVenta.costoEnvio,
        TotalFinal: resumenVenta.totalFinal,
        Tipo: "Venta",
      };
    });
  };

  const exportarVentasItems = async () => {
    const rows = generarFilasVentas();
    if (rows.length === 0) {
      alert("No hay datos para exportar con los filtros seleccionados");
      return;
    }
    const nombre = nombreRango(rangoRapidoVentas, fechaDesdeVentas, fechaHastaVentas, "ventas_items");
    await exportRowsWithFormatPrompt(nombre, rows);
  };
  const exportarVentasResumen = async () => {
    const rows = generarFilasVentasResumen();
    if (rows.length === 0) {
      alert("No hay datos para exportar con los filtros seleccionados");
      return;
    }
    const nombre = nombreRango(rangoRapidoVentas, fechaDesdeVentas, fechaHastaVentas, "ventas_resumen");
    await exportRowsWithFormatPrompt(nombre, rows);
  };

  const generarFilasPresupuestos = () => {
    return presupuestosData.flatMap((ppto) => {
      const fechaIso = ppto.fechaCreacion || ppto.fecha || null;
      if (!inRange(fechaIso, fechaDesdePres, fechaHastaPres)) return [];
      const items = Array.isArray(ppto.productos) && ppto.productos.length > 0 ? ppto.productos : (ppto.items || []);
      return items.map((p) => ({
        Fecha: fechaIso ? formatFechaCsv(fechaIso) : "",
        NumeroPedido: ppto.numeroPedido || "",
        Cliente: ppto.cliente?.nombre || "",
        Vendedor: ppto.vendedor || "Sin asignar",
        Producto: p.nombre || p.detalle || "",
        Cantidad: p.cantidad || 0,
        PrecioUnitario: p.precio || p.precioVenta || p.valorVenta || 0,
        DescuentoPct: p.descuento || p.descuentoPorcentaje || p?.discount?.percentage || 0,
        DescuentoMonto: p.descuentoMonto || p?.discount?.amount || 0,
        Subtotal: (p.subtotal != null ? p.subtotal : (Number(p.precio || 0) * Number(p.cantidad || 0))) || 0,
        Tipo: "Presupuesto",
      }));
    });
  };
  const exportarPresupuestosItems = async () => {
    const rows = generarFilasPresupuestos();
    if (rows.length === 0) {
      alert("No hay datos para exportar en el rango seleccionado");
      return;
    }
    const nombre = nombreRango(rangoRapidoPres, fechaDesdePres, fechaHastaPres, "presupuestos_items");
    await exportRowsWithFormatPrompt(nombre, rows);
  };

  const ventasFiltradasPorRango = useMemo(
    () =>
      ventasData.filter((v) => {
        const fechaIso = v.fechaCreacion || v.fecha || null;
        return inRange(fechaIso, fechaDesdeVentas, fechaHastaVentas);
      }),
    [ventasData, fechaDesdeVentas, fechaHastaVentas]
  );
  const ventasFiltradas = useMemo(() => {
    if (estadoPagoFiltros.length === 0) return ventasFiltradasPorRango;

    return ventasFiltradasPorRango.filter((venta) => {
      const estado = String(venta.estadoPago || "pendiente").trim().toLowerCase();
      return estadoPagoFiltros.includes(estado);
    });
  }, [ventasFiltradasPorRango, estadoPagoFiltros]);
  const resumenVentasFiltradas = useMemo(() => {
    return ventasFiltradas.reduce(
      (acc, venta) => {
        const estado = String(venta.estadoPago || "pendiente").trim().toLowerCase();
        const totalRaw = venta?.total;
        const total =
          totalRaw !== null && totalRaw !== undefined && `${totalRaw}`.trim() !== ""
            ? parseNumberLoose(totalRaw)
            : calcularResumenVentaExport(venta).totalFinal;

        acc.total += total;
        acc.cantidad += 1;

        if (!acc.porEstado[estado]) {
          acc.porEstado[estado] = { cantidad: 0, total: 0 };
        }

        acc.porEstado[estado].cantidad += 1;
        acc.porEstado[estado].total += total;
        return acc;
      },
      { cantidad: 0, total: 0, porEstado: {} }
    );
  }, [ventasFiltradas]);
  const presupuestosFiltradosPorRango = useMemo(
    () =>
      presupuestosData.filter((p) => {
        const fechaIso = p.fechaCreacion || p.fecha || null;
        return inRange(fechaIso, fechaDesdePres, fechaHastaPres);
      }),
    [presupuestosData, fechaDesdePres, fechaHastaPres]
  );

  const cantidadFilasVentas = useMemo(() => generarFilasVentas().length, [ventasFiltradas, calcularResumenVentaExport]);
  const cantidadVentasResumen = useMemo(() => ventasFiltradas.length, [ventasFiltradas]);
  const cantidadFilasPres = useMemo(() => generarFilasPresupuestos().length, [presupuestosData, fechaDesdePres, fechaHastaPres]);
  const limpiarFiltroEstado = useCallback(() => {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete("estados");
    nextParams.delete("estadoPago");
    const query = nextParams.toString();
    router.replace(query ? `/${lang}/ventas?${query}` : `/${lang}/ventas`);
  }, [router, searchParams, lang]);
  const aplicarFiltroEstado = useCallback((estados) => {
    const nextParams = new URLSearchParams(searchParams.toString());
    const valores = Array.isArray(estados)
      ? estados.map((estado) => String(estado || "").trim().toLowerCase()).filter(Boolean)
      : [];

    nextParams.delete("estadoPago");
    if (valores.length > 0) nextParams.set("estados", valores.join(","));
    else nextParams.delete("estados");

    const query = nextParams.toString();
    router.replace(query ? `/${lang}/ventas?${query}` : `/${lang}/ventas`);
  }, [router, searchParams, lang]);
  const formatearMoneda = useCallback((valor) => {
    return new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency: "ARS",
      maximumFractionDigits: 0,
    }).format(Number(valor || 0));
  }, []);

  return (
    <div className="flex flex-col gap-8 py-8 mx-auto font-sans">
      {/* Mensaje de estado del borrado */}
      {deleteMessage && (
        <div className={`mb-6 p-4 rounded-xl flex items-center gap-3 text-base font-medium shadow-lg border transition-all duration-500 ${
          deleteMessage.startsWith('✅') 
            ? "bg-gradient-to-r from-green-50 to-emerald-50 border-green-200 text-green-800 shadow-green-100" 
            : "bg-gradient-to-r from-red-50 to-rose-50 border-red-200 text-red-800 shadow-red-100"
        }`}>
          {deleteMessage.startsWith('✅') ? (
            <div className="w-10 h-10 bg-green-100 rounded-full flex items-center justify-center">
              <CheckCircle className="w-6 h-6 text-green-600" />
            </div>
          ) : (
            <div className="w-10 h-10 bg-red-100 rounded-full flex items-center justify-center">
              <AlertCircle className="w-6 h-6 text-red-600" />
            </div>
          )}
          <span className="font-semibold">{deleteMessage}</span>
        </div>
      )}

          {/* Botones de acción mejorados */}
    <div className="flex justify-between gap-4 mb-8 px-2">
      <div>
          <Button
          variant="default"
          className="w-full sm:w-auto flex items-center justify-center gap-3 px-6 py-4 text-base font-semibold rounded-xl shadow-lg bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 transition-all duration-300 transform hover:scale-105 hover:shadow-xl"
          onClick={() => router.push(`/${lang}/presupuestos/create`)}
            disabled={deleting}
          >
            <Icon
            icon="heroicons:document-plus"
            className="w-5 h-5"
            />
          <span className="hidden sm:inline">Crear Presupuesto</span>
          <span className="sm:hidden">Presupuesto</span>
          </Button>
        </div>
      <div>
          <Button
            variant="default"
          className="w-full sm:w-auto flex items-center justify-center gap-3 px-6 py-4 text-base font-semibold rounded-xl shadow-lg bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800 transition-all duration-300 transform hover:scale-105 hover:shadow-xl"
            onClick={() => router.push(`/${lang}/ventas/create`)}
            disabled={deleting}
          >
            <Icon
              icon="heroicons:shopping-cart"
            className="w-5 h-5"
            />
          <span className="hidden sm:inline">Crear Venta</span>
            <span className="sm:hidden">Venta</span>
          </Button>
        </div>
      </div>

          {/* Tablas mejoradas */}
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 px-2">
      {/* Tabla de Presupuestos - IZQUIERDA */}
      <Card className="rounded-2xl shadow-2xl border-0 bg-gradient-to-br from-white to-gray-50/50 overflow-hidden">
        <CardHeader className="pb-4 border-b border-gray-100 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-t-2xl">
          <CardTitle className="text-2xl font-bold text-gray-900 flex items-center gap-3">
            <div className="w-12 h-12 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-xl flex items-center justify-center shadow-lg">
              <Icon
                icon="heroicons:document-text"
                className="w-7 h-7 text-white"
              />
            </div>
            <div>
              <div className="text-2xl font-bold text-gray-900">Presupuestos</div>
              <div className="text-sm font-medium text-gray-600">Gestión de cotizaciones</div>
            </div>
              {deleting && (
                <div className="flex items-center gap-2 ml-auto">
                <div className="w-6 h-6 bg-blue-100 rounded-full flex items-center justify-center">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                </div>
                <span className="text-sm font-medium text-blue-600">Procesando...</span>
                </div>
              )}
            </CardTitle>
          </CardHeader>
        <CardContent className="pt-6 p-0">
          <div className="flex items-center justify-between px-4 pb-4 gap-3 flex-wrap">
            <div className="flex items-center gap-3 flex-wrap">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="gap-2">
                    <Icon icon="heroicons:calendar-days" className="w-4 h-4" />
                    <span>{labelRango(rangoRapidoPres)}</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuLabel>Rango rápido</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => { setRangoRapidoPres("hoy"); aplicarPreset("hoy", setFechaDesdePres, setFechaHastaPres); }}>
                    Hoy
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { setRangoRapidoPres("7d"); aplicarPreset("7d", setFechaDesdePres, setFechaHastaPres); }}>
                    Últimos 7 días
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { setRangoRapidoPres("30d"); aplicarPreset("30d", setFechaDesdePres, setFechaHastaPres); }}>
                    Últimos 30 días
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { setRangoRapidoPres("mes"); aplicarPreset("mes", setFechaDesdePres, setFechaHastaPres); }}>
                    Este mes
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { setRangoRapidoPres("ytd"); aplicarPreset("ytd", setFechaDesdePres, setFechaHastaPres); }}>
                    Año actual
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => { setRangoRapidoPres("custom"); aplicarPreset("custom", setFechaDesdePres, setFechaHastaPres); }}>
                    Personalizado
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <div className="flex items-center gap-2 text-xs text-gray-500">
                <span className="hidden sm:inline">Rango:</span>
                <span className="font-medium">{resumenRango(rangoRapidoPres, fechaDesdePres, fechaHastaPres)}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => { setRangoRapidoPres("custom"); setFechaDesdePres(""); setFechaHastaPres(""); }}>
                <Icon icon="heroicons:arrow-path" className="w-4 h-4 mr-1" />
                Limpiar
              </Button>
              <Button variant="default" size="sm" onClick={exportarPresupuestosItems} disabled={cantidadFilasPres === 0} className="flex items-center gap-2">
                <Icon icon="heroicons:arrow-down-tray" className="w-4 h-4" />
                <span>Exportar ítems</span>
                <span className="inline-flex items-center justify-center rounded-full bg-white/20 px-2 py-0.5 text-xs">
                  {cantidadFilasPres}
                </span>
              </Button>
            </div>
          </div>
          {rangoRapidoPres === "custom" && (
            <div className="px-4 pb-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500 whitespace-nowrap">Desde</span>
                <input
                  type="date"
                  value={fechaDesdePres}
                  onChange={(e) => setFechaDesdePres(e.target.value)}
                  className="border rounded-md px-2 py-1 h-9 flex-1 sm:flex-initial w-full sm:w-auto"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500 whitespace-nowrap">Hasta</span>
                <input
                  type="date"
                  value={fechaHastaPres}
                  onChange={(e) => setFechaHastaPres(e.target.value)}
                  className="border rounded-md px-2 py-1 h-9 flex-1 sm:flex-initial w-full sm:w-auto"
                />
              </div>
            </div>
          )}
          <div className="overflow-hidden rounded-b-2xl">
            <DataTableEnhanced 
              data={presupuestosFiltradosPorRango} 
              columns={columnsPresupuestos}
              searchPlaceholder="Buscar presupuestos..."
              className="border-0"
              defaultSorting={[{ id: "numeroPedido", desc: true }]}
              onRowClick={(presupuesto) => {
                router.push(`/${lang}/presupuestos/${presupuesto.id}`);
              }}
              compact={true}
            />
          </div>
          </CardContent>
        </Card>

      {/* Tabla de Ventas - DERECHA */}
      <Card className="rounded-2xl shadow-2xl border-0 bg-gradient-to-br from-white to-emerald-50/50 overflow-hidden">
        <CardHeader className="pb-4 border-b border-gray-100 bg-gradient-to-r from-emerald-50 to-teal-50 rounded-t-2xl">
          <CardTitle className="text-2xl font-bold text-gray-900 flex items-center gap-3">
            <div className="w-12 h-12 bg-gradient-to-br from-emerald-500 to-teal-600 rounded-xl flex items-center justify-center shadow-lg">
              <Icon
                icon="heroicons:shopping-cart"
                className="w-7 h-7 text-white"
              />
            </div>
            <div>
              <div className="text-2xl font-bold text-gray-900">Ventas</div>
              <div className="text-sm font-medium text-gray-600">Transacciones realizadas</div>
            </div>
              {deleting && (
                <div className="flex items-center gap-2 ml-auto">
                <div className="w-6 h-6 bg-emerald-100 rounded-full flex items-center justify-center">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                </div>
                <span className="text-sm font-medium text-emerald-600">Procesando...</span>
                </div>
              )}
            </CardTitle>
          </CardHeader>
        <CardContent className="pt-6 p-0">
          {estadoPagoFiltros.length > 0 && (
            <div className="mx-4 mb-4 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 shadow-sm">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-amber-900">
                      Mostrando {ventasFiltradas.length} venta{ventasFiltradas.length === 1 ? "" : "s"} con estado:
                    </span>
                    {estadoPagoFiltrosLabel.map((label) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          const estado = label.toLowerCase();
                          aplicarFiltroEstado([estado]);
                        }}
                        className="inline-flex"
                      >
                        <Badge variant="soft" color="warning" className="rounded-full px-2.5 py-1 cursor-pointer hover:opacity-90">
                          {label}
                        </Badge>
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-sm text-amber-900">
                    <span className="font-semibold">
                      Total filtrado: {formatearMoneda(resumenVentasFiltradas.total)}
                    </span>
                    {estadoPagoFiltros.map((estado) => {
                      const data = resumenVentasFiltradas.porEstado[estado];
                      if (!data) return null;
                      const label = estadoPagoFiltrosLabel.find(
                        (item) => item.toLowerCase() === estado
                      ) || estado;
                      return (
                        <button
                          key={`resumen-${estado}`}
                          type="button"
                          onClick={() => aplicarFiltroEstado([estado])}
                          className="inline-flex"
                        >
                          <Badge
                            variant="soft"
                            color="secondary"
                            className="rounded-full px-2.5 py-1 cursor-pointer hover:opacity-90"
                          >
                            {label}: {data.cantidad} | {formatearMoneda(data.total)}
                          </Badge>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <Button variant="outline" size="sm" onClick={limpiarFiltroEstado}>
                  <X className="w-4 h-4 mr-1" />
                  Ver todas
                </Button>
              </div>
            </div>
          )}
          <div className="flex items-center justify-between px-4 pb-4 gap-3 flex-wrap">
            <div className="flex items-center gap-3 flex-wrap">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="gap-2">
                    <Icon icon="heroicons:calendar-days" className="w-4 h-4" />
                    <span>{labelRango(rangoRapidoVentas)}</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuLabel>Rango rápido</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => { setRangoRapidoVentas("hoy"); aplicarPreset("hoy", setFechaDesdeVentas, setFechaHastaVentas); }}>
                    Hoy
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { setRangoRapidoVentas("7d"); aplicarPreset("7d", setFechaDesdeVentas, setFechaHastaVentas); }}>
                    Últimos 7 días
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { setRangoRapidoVentas("30d"); aplicarPreset("30d", setFechaDesdeVentas, setFechaHastaVentas); }}>
                    Últimos 30 días
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { setRangoRapidoVentas("mes"); aplicarPreset("mes", setFechaDesdeVentas, setFechaHastaVentas); }}>
                    Este mes
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { setRangoRapidoVentas("ytd"); aplicarPreset("ytd", setFechaDesdeVentas, setFechaHastaVentas); }}>
                    Año actual
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => { setRangoRapidoVentas("custom"); aplicarPreset("custom", setFechaDesdeVentas, setFechaHastaVentas); }}>
                    Personalizado
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <div className="flex items-center gap-2 text-xs text-gray-500">
                <span className="hidden sm:inline">Rango:</span>
                <span className="font-medium">{resumenRango(rangoRapidoVentas, fechaDesdeVentas, fechaHastaVentas)}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => { setRangoRapidoVentas("custom"); setFechaDesdeVentas(""); setFechaHastaVentas(""); }}>
                <Icon icon="heroicons:arrow-path" className="w-4 h-4 mr-1" />
                Limpiar
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="default" size="sm" className="flex items-center gap-2">
                    <Icon icon="heroicons:arrow-down-tray" className="w-4 h-4" />
                    <span>Exportar</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={exportarVentasResumen} disabled={cantidadVentasResumen === 0}>
                    Ventas (resumen) · {cantidadVentasResumen}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={exportarVentasItems} disabled={cantidadFilasVentas === 0}>
                    Ítems (detalle) · {cantidadFilasVentas}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          {rangoRapidoVentas === "custom" && (
            <div className="px-4 pb-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500 whitespace-nowrap">Desde</span>
                <input
                  type="date"
                  value={fechaDesdeVentas}
                  onChange={(e) => setFechaDesdeVentas(e.target.value)}
                  className="border rounded-md px-2 py-1 h-9 flex-1 sm:flex-initial w-full sm:w-auto"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500 whitespace-nowrap">Hasta</span>
                <input
                  type="date"
                  value={fechaHastaVentas}
                  onChange={(e) => setFechaHastaVentas(e.target.value)}
                  className="border rounded-md px-2 py-1 h-9 flex-1 sm:flex-initial w-full sm:w-auto"
                />
              </div>
            </div>
          )}
          <div className="overflow-hidden rounded-b-2xl">
            <DataTableEnhanced 
              data={ventasFiltradas} 
              columns={columnsVentas}
              searchPlaceholder="Buscar ventas..."
              className="border-0"
              defaultSorting={[{ id: "numeroPedido", desc: true }]}
              onRowClick={(venta) => {
                router.push(`/${lang}/ventas/${venta.id}`);
              }}
              compact={true}
            />
          </div>
          </CardContent>
        </Card>
      </div>

      {/* Diálogo de confirmación de eliminación mejorado */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent className="w-[95vw] max-w-md rounded-2xl border-0 shadow-2xl bg-white">
          <DialogHeader className="text-center pb-4">
            <div className="w-16 h-16 bg-gradient-to-br from-red-100 to-rose-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-8 h-8 text-red-600" />
            </div>
            <DialogTitle className="text-xl font-bold text-gray-900">
              Confirmar Eliminación
            </DialogTitle>
            <DialogDescription className="text-gray-600 mt-2">
              ¿Estás seguro de que quieres eliminar este {deleteType === 'venta' ? 'venta' : 'presupuesto'}?
            </DialogDescription>
          </DialogHeader>

          <div className="bg-gradient-to-r from-red-50 to-rose-50 rounded-xl p-4 mb-6 border border-red-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-red-100 rounded-full flex items-center justify-center">
                <Info className="w-5 h-5 text-red-600" />
              </div>
              <div className="flex-1">
                <div className="font-semibold text-red-800">
                  {itemToDelete?.name || 'Elemento'}
                </div>
                <div className="text-sm text-red-700">
                  {deleteType === 'venta' 
                    ? 'Elegí si querés reponer stock al eliminar esta venta.'
                    : 'Esta acción eliminará el presupuesto permanentemente.'
                  }
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="flex flex-col sm:flex-row gap-3 pt-4">
            <Button
              variant="outline"
              onClick={() => {
                setShowDeleteDialog(false);
                setItemToDelete(null);
                setRestoreStockOnDelete(true);
              }}
              className="w-full sm:w-auto px-6 py-3 rounded-xl border-gray-300 text-gray-700 hover:bg-gray-50 hover:border-gray-400 transition-all duration-200 font-medium"
              disabled={deleting}
            >
              <X className="w-4 h-4 mr-2" />
              Cancelar
            </Button>
            {deleteType === "venta" ? (
              <>
                <Button
                  variant="destructive"
                  onClick={() => confirmDelete({ restoreStockOnDelete: true })}
                  className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 shadow-lg hover:shadow-xl transition-all duration-200 font-medium transform hover:scale-105"
                  disabled={deleting}
                >
                  {deleting ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Eliminando...
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4 mr-2" />
                      Eliminar y reponer stock
                    </>
                  )}
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => confirmDelete({ restoreStockOnDelete: false })}
                  className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 shadow-lg hover:shadow-xl transition-all duration-200 font-medium transform hover:scale-105"
                  disabled={deleting}
                >
                  {deleting ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Eliminando...
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4 mr-2" />
                      Eliminar sin tocar stock
                    </>
                  )}
                </Button>
              </>
            ) : (
              <Button
                variant="destructive"
                onClick={confirmDelete}
                className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 shadow-lg hover:shadow-xl transition-all duration-200 font-medium transform hover:scale-105"
                disabled={deleting}
              >
                {deleting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Eliminando...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4 mr-2" />
                    Eliminar
                  </>
                )}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default VentasPage;
