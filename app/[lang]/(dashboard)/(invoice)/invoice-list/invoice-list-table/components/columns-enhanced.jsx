"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { db } from "@/lib/firebase";
import { addDoc, collection, doc, getDoc, serverTimestamp, updateDoc } from "firebase/firestore";
import { AlertCircle, Calendar, CheckCircle, ChevronDown, Clock, DollarSign, FileText, Loader2, Package, Receipt, ShoppingCart, Trash2, User, XCircle } from "lucide-react";
import { useState } from "react";

const CBTE_TIPO_MAP = {
  "Factura A": 1,
  "Factura B": 6,
  "Factura C": 11,
  "Nota de Crédito A": 3,
  "Nota de Crédito B": 8,
  "Nota de Crédito C": 13,
};

const normalizarCondicionIva = (valor) => {
  const ciLower = String(valor || "").toLowerCase();
  if (!ciLower) return "Consumidor Final";
  if (ciLower.includes("inscripto") || ciLower.includes("ri")) return "Responsable Inscripto";
  if (ciLower.includes("monotributo") || ciLower.includes("rm")) return "Monotributo";
  if (ciLower.includes("exento")) return "Exento";
  return "Consumidor Final";
};

const resolverEstrategiaFiscal = ({ docRaw, condIvaNormalizada }) => {
  if (!docRaw || docRaw.length < 7) {
    return { requiereManual: true, motivo: "Documento faltante o inválido para facturar automáticamente." };
  }

  // Regla operativa pedida: DNI (7/8) => Factura B. Documento tributario (11) => Factura A.
  if (docRaw.length <= 8) {
    return {
      requiereManual: false,
      tipoDocumento: "DNI",
      tipoComprobante: "Factura B",
      condicionIva: "Consumidor Final",
    };
  }

  if (docRaw.length === 11) {
    return {
      requiereManual: false,
      tipoDocumento: "CUIT",
      tipoComprobante: "Factura A",
      condicionIva: condIvaNormalizada === "Responsable Inscripto" ? condIvaNormalizada : "Responsable Inscripto",
    };
  }

  return {
    requiereManual: true,
    motivo: "Documento con longitud inválida para auto-facturar. Debe ser DNI (7/8) o CUIT (11).",
  };
};

const toArray = (value) => {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
};

const construirErrorAfip = (fecaeData) => {
  const result = fecaeData?.data?.FECAESolicitarResult;
  const cabResultado = result?.FeCabResp?.Resultado;
  const det = result?.FeDetResp?.FECAEDetResponse;
  const detResp = Array.isArray(det) ? det[0] : det;
  const detResultado = detResp?.Resultado;
  const obs = toArray(detResp?.Observaciones?.Obs)
    .map((x) => `${x?.Code || "s/c"}: ${x?.Msg || "Sin detalle"}`)
    .filter(Boolean);
  const err = toArray(result?.Errors?.Err)
    .map((x) => `${x?.Code || "s/c"}: ${x?.Msg || "Sin detalle"}`)
    .filter(Boolean);

  const detalle = [...obs, ...err].join(" | ");
  if (detalle) return `Rechazado por ARCA/AFIP (${cabResultado || detResultado || "R"}): ${detalle}`;
  return "Rechazado por ARCA/AFIP sin autorización.";
};

const getFechaLocalISO = (baseDate = new Date()) => {
  const d = new Date(baseDate);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const FacturandoModal = ({ open, steps, currentStep, result, error, onClose }) => {
  if (!open) return null;
  const totalSteps = steps.length;
  const completedSteps = steps.filter((s) => s.done).length;
  const progress = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;
  const isDone = result != null;
  const isError = error != null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden border border-gray-100">
        <div className="bg-gradient-to-r from-blue-600 to-indigo-700 px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center">
              <Receipt className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-white font-bold text-lg">Emitiendo Factura</h2>
              <p className="text-blue-200 text-sm">Comunicando con ARCA/AFIP...</p>
            </div>
          </div>
        </div>
        <div className="px-6 py-5 space-y-5">
          <div className="space-y-2">
            <div className="flex justify-between text-sm font-medium text-gray-600">
              <span>Progreso</span>
              <span>{progress}%</span>
            </div>
            <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-700 ease-in-out"
                style={{
                  width: `${progress}%`,
                  background: isError
                    ? "linear-gradient(to right,#ef4444,#f87171)"
                    : isDone
                      ? "linear-gradient(to right,#10b981,#34d399)"
                      : "linear-gradient(to right,#3b82f6,#6366f1)",
                }}
              />
            </div>
          </div>
          <div className="space-y-2">
            {steps.map((step, i) => {
              const isActive = i === currentStep && !isDone && !isError;
              const isCompleted = step.done;
              return (
                <div key={i} className={`flex items-center gap-3 p-3 rounded-xl transition-all duration-300 ${isActive ? "bg-blue-50 border border-blue-200" : isCompleted ? "bg-emerald-50 border border-emerald-100" : "bg-gray-50 border border-gray-100"}`}>
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${isCompleted ? "bg-emerald-100" : isActive ? "bg-blue-100" : "bg-gray-200"}`}>
                    {isCompleted ? <CheckCircle className="w-4 h-4 text-emerald-600" /> : isActive ? <Loader2 className="w-4 h-4 text-blue-600 animate-spin" /> : <div className="w-2 h-2 rounded-full bg-gray-400" />}
                  </div>
                  <span className={`text-sm font-medium ${isCompleted ? "text-emerald-800" : isActive ? "text-blue-800" : "text-gray-400"}`}>{step.label}</span>
                </div>
              );
            })}
          </div>
          {isDone && !isError && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm space-y-1">
              <p className="font-bold text-emerald-900 flex items-center gap-2"><CheckCircle className="w-4 h-4" /> ¡Factura aprobada por ARCA!</p>
              <p className="text-emerald-800">Comprobante N°: <strong>{result?.numeroComprobante}</strong></p>
              <p className="text-emerald-800">CAE: <strong>{result?.cae}</strong></p>
              <p className="text-emerald-800">Vencimiento: <strong>{result?.vencimientoCae}</strong></p>
            </div>
          )}
          {isError && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm">
              <p className="font-bold text-red-900 flex items-center gap-2 mb-1"><AlertCircle className="w-4 h-4" /> Error en la facturación</p>
              <p className="text-red-800">{error}</p>
            </div>
          )}
          {(isDone || isError) && (
            <Button className="w-full rounded-xl" variant={isError ? "destructive" : "default"} onClick={onClose}>
              {isError ? "Cerrar" : "Listo"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

const AutoFacturarButton = ({ venta, locale }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [steps, setSteps] = useState([]);
  const [currentStep, setCurrentStep] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const STEPS_DEF = [
    { label: "Buscando datos fiscales del cliente", done: false },
    { label: "Firmando con certificado AFIP (WSAA)", done: false },
    { label: "Consultando último comprobante autorizado", done: false },
    { label: "Solicitando CAE a ARCA", done: false },
    { label: "Guardando comprobante en el sistema", done: false },
  ];

  const markDone = (idx) => setSteps((prev) => prev.map((s, i) => i === idx ? { ...s, done: true } : s));

  const fallbackToManual = () => {
    sessionStorage.setItem("facturaPrefill", JSON.stringify(venta));
    window.location.href = `/${locale}/facturacion/create`;
  };

  const handleClick = async (e) => {
    e.stopPropagation();

    let cliData = null;
    let clienteId = venta.cliente?.id || null;

    if (clienteId) {
      try {
        const cliSnap = await getDoc(doc(db, "clientes", clienteId));
        if (cliSnap.exists()) {
          cliData = cliSnap.data();
        }
      } catch (err) {
        console.warn("[AutoFacturar] Error buscando cliente en Firestore, usando datos embebidos:", err.message);
      }
    }

    const cli = venta.cliente || {};
    const merged = {
      nombre: cliData?.nombre || cliData?.razonSocial || cli.nombre || cli.razonSocial || "",
      documento: cliData?.documento || cliData?.cuit || cliData?.dni || cli.cuit || cli.documento || cli.dni || "",
      condIva: cliData?.condicionIva || cliData?.condicion_iva || cliData?.tipoIva || cli.condicionIva || cli.condicion_iva || cli.tipoIva || "",
      direccion: cliData?.direccion || cli.direccion || "",
      localidad: cliData?.localidad || cli.localidad || venta.localidad || "",
      partido: cliData?.partido || cli.partido || venta.partido || "",
      provincia: cliData?.provincia || cli.provincia || venta.provincia || "",
    };

    const docRaw = String(merged.documento).trim().replace(/\D/g, "");
    const condIvaNormalizada = normalizarCondicionIva(merged.condIva);
    const estrategiaFiscal = resolverEstrategiaFiscal({ docRaw, condIvaNormalizada });
    if (estrategiaFiscal.requiereManual) {
      console.warn("[AutoFacturar] Derivando a facturación manual:", estrategiaFiscal.motivo);
      return fallbackToManual();
    }

    const finalDocRaw = docRaw;
    const finalMappedDoc = estrategiaFiscal.tipoDocumento;
    const ivaVal = estrategiaFiscal.condicionIva;

    const items = venta.productos || venta.items || [];
    let baseTotal = 0;
    if (venta.total != null && Number(venta.total) > 0) {
      baseTotal = Number(venta.total);
    } else {
      baseTotal = items.reduce((acc, cur) => acc + Number(cur.cantidad || 1) * Number(cur.precio || cur.precioVenta || cur.valorVenta || 0), 0);
      if (venta.descuentoTotal) baseTotal -= Number(venta.descuentoTotal);
    }

    if (baseTotal <= 0) {
      return fallbackToManual();
    }

    const ventaTipo = typeof venta.tipoComprobante === "string" ? venta.tipoComprobante.trim() : "";
    const tipoComprobante = CBTE_TIPO_MAP[ventaTipo] ? ventaTipo : estrategiaFiscal.tipoComprobante;
    const impTotal = parseFloat(baseTotal.toFixed(2));
    const esFacturaC = tipoComprobante.includes(" C");
    const impNeto = esFacturaC ? impTotal : parseFloat((baseTotal / 1.21).toFixed(2));
    const impIVA = esFacturaC ? 0 : parseFloat((impTotal - impNeto).toFixed(2));

    const dirBase = (venta.usarDireccionCliente === false ? venta.direccionEnvio : null) || merged.direccion || "";
    const partes = [dirBase, merged.localidad, merged.partido, merged.provincia].filter((p) => p && p.trim());
    const partesUnicas = [...new Set(partes.map((p) => p.trim().toLowerCase()))].map((p) => p.charAt(0).toUpperCase() + p.slice(1));
    const domicilioFactura = partesUnicas.join(", ") || "";

    setSteps(STEPS_DEF.map((s) => ({ ...s, done: false })));
    setCurrentStep(0);
    setResult(null);
    setError(null);
    setModalOpen(true);

    try {
      markDone(0);

      setCurrentStep(1);
      const authResp = await fetch("/api/afip/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ service: "wsfe" }),
      });
      const authData = await authResp.json();
      if (!authData.success) throw new Error("Error en la autenticación AFIP (WSAA).");
      markDone(1);

      setCurrentStep(2);
      const cbteTipo = CBTE_TIPO_MAP[tipoComprobante] ?? 6;
      const ptoVta = Number(String(venta.puntoVenta || "0004").replace(/\D/g, "")) || 4;
      const ultimoResp = await fetch("/api/afip/facturas/FECompUltimoAutorizado", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: authData.data.token, sign: authData.data.sign, PtoVta: ptoVta, CbteTipo: cbteTipo }),
      });
      const ultimoData = await ultimoResp.json();
      if (!ultimoData.success) throw new Error("Error al consultar el último comprobante.");
      const cbteNro = ultimoData.data?.CbteNro ?? 0;
      markDone(2);

      setCurrentStep(3);
      const fecaeResp = await fetch("/api/afip/facturas/FECAESolicitar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: authData.data.token,
          sign: authData.data.sign,
          CbteNro: cbteNro,
          tipoComprobante,
          puntoVenta: String(ptoVta).padStart(4, "0"),
          conceptoGlobal: "Productos",
          tipoDocumento: finalMappedDoc,
          numeroDocumento: finalDocRaw,
          condicionIva: ivaVal,
          impTotal,
          impNeto,
          impIVA,
        }),
      });
      const fecaeData = await fecaeResp.json();
      if (!fecaeData.success) throw new Error("La AFIP rechazó el comprobante.");
      const detResp = fecaeData.data?.FECAESolicitarResult?.FeDetResp?.FECAEDetResponse?.[0] ?? fecaeData.data?.FECAESolicitarResult?.FeDetResp?.FECAEDetResponse;
      if (fecaeData.data?.FECAESolicitarResult?.FeCabResp?.Resultado !== "A") {
        throw new Error(construirErrorAfip(fecaeData));
      }
      const numeroComprobante = String(fecaeData.numeroCbte ?? cbteNro + 1).padStart(8, "0");
      markDone(3);

      setCurrentStep(4);
      const newItems = items.length > 0
        ? items.map((p) => ({
            nombre: p.nombre || p.descripcion || "",
            cantidad: Number(p.cantidad || 1),
            precio: Number(p.precio || p.precioVenta || 0),
            subtotal: Number(p.cantidad || 1) * Number(p.precio || p.precioVenta || 0),
          }))
        : [{ nombre: `Venta ${venta.numeroPedido || ""}`, cantidad: 1, precio: impTotal, subtotal: impTotal }];
      if (venta.descuentoTotal) newItems.push({ nombre: "Descuento / Bonificación", cantidad: 1, precio: -Number(venta.descuentoTotal), subtotal: -Number(venta.descuentoTotal) });
      await addDoc(collection(db, "facturas"), {
        ventaId: venta.id,
        numeroPedido: venta.numeroPedido,
        tipoComprobante,
        puntoVenta: String(ptoVta).padStart(4, "0"),
        numeroComprobante,
        cae: detResp.CAE,
        vencimientoCae: detResp.CAEFchVto,
        fechaEmision: getFechaLocalISO(),
        concepto: "Productos",
        condicionVenta: venta.formaPago || "Contado",
        cliente: {
          id: clienteId || null,
          razonSocial: merged.nombre,
          tipoDocumento: finalMappedDoc,
          numeroDocumento: finalDocRaw,
          condicionIva: ivaVal,
          domicilio: domicilioFactura,
        },
        montos: { subtotal: baseTotal, total: impTotal, neto: impNeto, iva: impIVA },
        items: newItems,
        estadoAFIP: "Aprobado",
        fechaCreacion: serverTimestamp(),
      });
      await updateDoc(doc(db, "ventas", venta.id), {
        facturaVinculada: numeroComprobante,
        estadoAFIP: "Facturado",
        estadoPago: "pagado",
        estadoFacturacion: "facturado",
        fechaFacturacion: serverTimestamp(),
      });
      markDone(4);
      setResult({ numeroComprobante, cae: detResp.CAE, vencimientoCae: detResp.CAEFchVto });
    } catch (err) {
      console.error("Auto-Facturar falló:", err);
      setError(err.message || "Error inesperado.");
    }
  };

  return (
    <>
      <FacturandoModal open={modalOpen} steps={steps} currentStep={currentStep} result={result} error={error} onClose={() => setModalOpen(false)} />
      <Button
        size="sm"
        variant="outline"
        className="h-8 px-3 bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100 hover:border-blue-300 transition-all duration-200"
        title="Facturar"
        onClick={handleClick}
        disabled={modalOpen || venta.estadoAFIP === "Facturado"}
      >
        <Receipt className="w-4 h-4 mr-1" />
        {venta.estadoAFIP === "Facturado" ? "Facturado" : "Facturar"}
      </Button>
    </>
  );
};

// Función para formatear fecha
const formatDate = (dateString) => {
  if (!dateString) return "-";
  try {
    const fecha = new Date(dateString);
    return (
      fecha.toLocaleDateString("es-AR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
      }) +
      " " +
      fecha.toLocaleTimeString("es-AR", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      })
    );
  } catch {
    return dateString;
  }
};

// Función para obtener el color del estado
const getStatusColor = (status) => {
  switch (status?.toLowerCase()) {
    case "pagado":
    case "paid":
    case "confirmed":
      return "bg-green-100 text-green-800 border-green-200";
    case "pendiente":
    case "pending":
    case "closed":
      return "bg-yellow-100 text-yellow-800 border-yellow-200";
    case "parcial":
      return "bg-blue-100 text-blue-800 border-blue-200";
    default:
      return "bg-gray-100 text-gray-800 border-gray-200";
  }
};

// Función para obtener el icono del estado
const getStatusIcon = (status) => {
  switch (status?.toLowerCase()) {
    case "pagado":
    case "paid":
    case "confirmed":
      return <CheckCircle className="w-4 h-4" />;
    case "pendiente":
    case "pending":
    case "closed":
      return <Clock className="w-4 h-4" />;
    case "parcial":
      return <AlertCircle className="w-4 h-4" />;
    default:
      return <XCircle className="w-4 h-4" />;
  }
};

// Función para formatear moneda
const formatCurrency = (amount) => {
  if (!amount || isNaN(amount)) return "0";
  return new Intl.NumberFormat("es-AR", {
    style: "decimal",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
};

const getProductos = (record) => {
  const productos = Array.isArray(record?.productos) ? record.productos : [];
  const items = Array.isArray(record?.items) ? record.items : [];
  const source = productos.length > 0 ? productos : items;

  return source
    .map((item, index) => ({
      id: item?.id || `${item?.nombre || item?.descripcion || item?.detalle || "producto"}-${index}`,
      nombre: item?.nombre || item?.descripcion || item?.detalle || `Producto ${index + 1}`,
      cantidad: Number(item?.cantidad || 1),
    }))
    .filter((item) => Boolean(item.nombre));
};

const toFirstCap = (value) => {
  const normalized = String(value || "").trim();
  if (!normalized) return "-";
  return normalized.charAt(0).toUpperCase() + normalized.slice(1).toLowerCase();
};

const formatUsuario = (value) => {
  const raw = String(value || "").trim();
  if (!raw) return "-";

  if (raw.includes("@")) {
    const localPart = raw.split("@")[0] || "";
    const firstName = localPart.split(/[._-]/).find(Boolean) || localPart;
    return toFirstCap(firstName);
  }

  return toFirstCap(raw.split(" ")[0]);
};

const resolveUsuarioRaw = (record) =>
  record?.vendedor ||
  record?.usuario ||
  record?.userEmail ||
  record?.createdByEmail ||
  record?.createdBy?.email ||
  record?.updatedByEmail ||
  "-";

const ProductosCell = ({ row }) => {
  const productos = getProductos(row.original);
  if (productos.length === 0) {
    return (
      <Badge variant="soft" color="secondary" className="rounded-md px-2 py-0.5 text-[11px]">
        Sin productos
      </Badge>
    );
  }

  const nombres = productos.map((p) => p.nombre).filter(Boolean);
  const preview = nombres.slice(0, 2).join(" - ");
  const restantes = Math.max(0, nombres.length - 2);
  const resumen = restantes > 0 ? `${preview} +${restantes}` : preview;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
        <button type="button" className="max-w-[240px] text-left">
          <Badge
            variant="soft"
            color="info"
            className="inline-flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1 text-[11px] leading-none"
            title={nombres.join(" - ")}
          >
            <span className="inline-flex min-w-0 items-center gap-1">
              <Package className="w-3 h-3 shrink-0" />
              <span className="truncate">{resumen}</span>
            </span>
            <span className="inline-flex items-center gap-1 shrink-0 opacity-80">
              <span>{productos.length}</span>
              <ChevronDown className="w-3 h-3" />
            </span>
          </Badge>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="flex items-center gap-2 text-xs">
          <Package className="w-4 h-4" />
          Productos del documento
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {productos.map((producto, index) => (
          <DropdownMenuItem
            key={`dropdown-${producto.id}`}
            className="flex items-center justify-between gap-2 py-1.5"
            onSelect={(e) => e.preventDefault()}
          >
            <span className="truncate text-xs">
              {index + 1}. {producto.nombre}
            </span>
            <span className="text-[11px] text-muted-foreground">x{producto.cantidad}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

// Columnas para la tabla de presupuestos
export const columnsPresupuestos = [
  {
    accessorKey: "numeroPedido",
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <FileText className="w-4 h-4 text-blue-600" />
        <span className="font-semibold">N° Pedido</span>
      </div>
    ),
    cell: ({ row }) => (
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 bg-gradient-to-br from-blue-100 to-blue-200 rounded-lg flex items-center justify-center">
          <FileText className="w-5 h-5 text-blue-600" />
        </div>
        <div className="flex flex-col">
          <span className="font-mono text-sm font-semibold text-gray-900">
            {row.getValue("numeroPedido") || row.getValue("id")?.slice(-8)}
          </span>
        </div>
      </div>
    ),
    enableSorting: true,
  },
  {
    accessorKey: "cliente",
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <User className="w-4 h-4 text-indigo-600" />
        <span className="font-semibold">Cliente</span>
      </div>
    ),
    cell: ({ row }) => (
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 bg-gradient-to-br from-indigo-100 to-indigo-200 rounded-full flex items-center justify-center">
          <span className="text-sm font-semibold text-indigo-700">
            {(row?.original?.cliente?.nombre || "C")[0].toUpperCase()}
          </span>
        </div>
        <div className="flex flex-col">
          <span className="text-sm font-semibold text-gray-900 whitespace-nowrap">
            {(row?.original?.cliente?.nombre || "-").toUpperCase()}
          </span>
          <div className="mt-0.5 max-w-[240px]">
            <ProductosCell row={row} />
          </div>
        </div>
      </div>
    ),
    enableSorting: true,
  },
  {
    accessorKey: "fechaCreacion",
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <Calendar className="w-4 h-4 text-green-600" />
        <span className="font-semibold">Fecha</span>
      </div>
    ),
    cell: ({ row }) => {
      const fecha = row.getValue("fechaCreacion");
      return (
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-gradient-to-br from-green-100 to-green-200 rounded-lg flex items-center justify-center">
            <Calendar className="w-4 h-4 text-green-600" />
          </div>
          <span className="text-sm font-medium text-gray-900">
            {formatDate(fecha)}
          </span>
        </div>
      );
    },
    enableSorting: true,
  },
  {
    accessorKey: "total",
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <DollarSign className="w-4 h-4 text-emerald-600" />
        <span className="font-semibold">Total</span>
      </div>
    ),
    cell: ({ row }) => (
      <div className="flex items-center gap-1">
        <div className="w-8 h-8 bg-gradient-to-br from-emerald-100 to-emerald-200 rounded-lg flex items-center justify-center">
          <DollarSign className="w-4 h-4 text-emerald-600" />
        </div>
        <span className="font-bold text-sm text-gray-900">
          {formatCurrency(row.getValue("total") || 0)}
        </span>
      </div>
    ),
    enableSorting: true,
  },
  {
    id: "usuario",
    accessorFn: (row) => formatUsuario(resolveUsuarioRaw(row)),
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <User className="w-4 h-4 text-purple-600" />
        <span className="font-semibold">Usuario</span>
      </div>
    ),
    cell: ({ row }) => {
      const usuario = formatUsuario(resolveUsuarioRaw(row?.original));
      return (
        <div className="inline-flex items-center gap-1.5 rounded-md bg-purple-50/70 px-1.5 py-0.5">
          <div className="w-6 h-6 bg-gradient-to-br from-purple-100 to-purple-200 rounded-full flex items-center justify-center">
            <span className="text-[10px] font-semibold text-purple-700">
              {(usuario || "U")[0].toUpperCase()}
            </span>
          </div>
          <span className="text-xs font-medium text-gray-700">
            {usuario}
          </span>
        </div>
      );
    },
  },
  {
    id: "actions",
    header: "Acciones",
    cell: ({ row }) => {
      return (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-3 bg-red-50 border-red-200 text-red-700 hover:bg-red-100 hover:border-red-300 transition-all duration-200"
            title="Eliminar"
            onClick={(e) => {
              e.stopPropagation(); // Prevenir que se active el click de la fila
              window.dispatchEvent(
                new CustomEvent("deletePresupuesto", {
                  detail: { id: row.original.id },
                })
              );
            }}
          >
            <Trash2 className="w-4 h-4 mr-1" />
            Eliminar
          </Button>
        </div>
      );
    },
    enableSorting: false,
  },
];

// Columnas para la tabla de ventas
export const columnsVentas = [
  {
    accessorKey: "numeroPedido",
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <ShoppingCart className="w-4 h-4 text-emerald-600" />
        <span className="font-semibold">N° Pedido</span>
      </div>
    ),
    cell: ({ row }) => (
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 bg-gradient-to-br from-emerald-100 to-emerald-200 rounded-lg flex items-center justify-center">
          <ShoppingCart className="w-5 h-5 text-emerald-600" />
        </div>
        <div className="flex flex-col">
          <span className="font-mono text-sm font-semibold text-gray-900">
            {row.getValue("numeroPedido") || row.getValue("id")?.slice(-8)}
          </span>
        </div>
      </div>
    ),
    enableSorting: true,
  },
  {
    accessorKey: "cliente",
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <User className="w-4 h-4 text-indigo-600" />
        <span className="font-semibold">Cliente</span>
      </div>
    ),
    cell: ({ row }) => (
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 bg-gradient-to-br from-indigo-100 to-indigo-200 rounded-full flex items-center justify-center">
          <span className="text-sm font-semibold text-indigo-700">
            {(row?.original?.cliente?.nombre || "C")[0].toUpperCase()}
          </span>
        </div>
        <div className="flex flex-col">
          <span className="text-sm font-semibold text-gray-900 whitespace-nowrap">
            {(row?.original?.cliente?.nombre || "-").toUpperCase()}
          </span>
          <div className="mt-0.5 max-w-[240px]">
            <ProductosCell row={row} />
          </div>
        </div>
      </div>
    ),
    enableSorting: true,
  },
  {
    accessorKey: "fechaCreacion",
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <Calendar className="w-4 h-4 text-green-600" />
        <span className="font-semibold">Fecha</span>
      </div>
    ),
    cell: ({ row }) => {
      const fecha = row.getValue("fechaCreacion");
      return (
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-gradient-to-br from-green-100 to-green-200 rounded-lg flex items-center justify-center">
            <Calendar className="w-4 h-4 text-green-600" />
          </div>
          <span className="text-sm font-medium text-gray-900">
            {formatDate(fecha)}
          </span>
        </div>
      );
    },
    enableSorting: true,
  },
  {
    accessorKey: "total",
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <DollarSign className="w-4 h-4 text-emerald-600" />
        <span className="font-semibold">Total</span>
      </div>
    ),
    cell: ({ row }) => (
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 bg-gradient-to-br from-emerald-100 to-emerald-200 rounded-lg flex items-center justify-center">
          <DollarSign className="w-4 h-4 text-emerald-600" />
        </div>
        <span className="font-bold text-sm text-gray-900">
          {formatCurrency(row.getValue("total") || 0)}
        </span>
      </div>
    ),
    enableSorting: true,
  },
  {
    accessorKey: "estadoPago",
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <CheckCircle className="w-4 h-4 text-purple-600" />
        <span className="font-semibold">Estado</span>
      </div>
    ),
    cell: ({ row }) => {
      const status = row.getValue("estadoPago") || row.getValue("status");
      return (
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-gradient-to-br from-purple-100 to-purple-200 rounded-lg flex items-center justify-center">
            {getStatusIcon(status)}
          </div>
          <Badge
            className={`rounded-full px-3 py-1 text-xs font-medium border ${getStatusColor(status)}`}
          >
            {status || "No especificado"}
          </Badge>
        </div>
      );
    },
    enableSorting: true,
  },
  {
    accessorKey: "montoAbonado",
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <DollarSign className="w-4 h-4 text-blue-600" />
        <span className="font-semibold">Abonado</span>
      </div>
    ),
    cell: ({ row }) => {
      // Calcular monto abonado desde el array pagos
      const pagos = row.original.pagos || [];
      const montoAbonado = Array.isArray(pagos) && pagos.length > 0 
        ? pagos.reduce((acc, pago) => acc + Number(pago.monto || 0), 0)
        : Number(row.original.montoAbonado || 0); // Fallback al campo antiguo
      
      const total = row.getValue("total") || 0;
      const porcentaje = total > 0 ? (montoAbonado / total) * 100 : 0;
      
      // Determinar el color basado en el estado de pago
      const estadoPago = row.original.estadoPago;
      let colorClase = "text-gray-900";
      let porcentajeColor = "text-gray-500";
      
      if (estadoPago === "pagado") {
        colorClase = "text-green-700";
        porcentajeColor = "text-green-600";
      } else if (estadoPago === "parcial") {
        colorClase = "text-blue-700";
        porcentajeColor = "text-blue-600";
      } else if (estadoPago === "pendiente") {
        colorClase = "text-red-700";
        porcentajeColor = "text-red-600";
      }
      
      return (
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-gradient-to-br from-blue-100 to-blue-200 rounded-lg flex items-center justify-center">
            <DollarSign className="w-4 h-4 text-blue-600" />
          </div>
          <div className="flex flex-col">
            <span className={`font-semibold text-sm ${colorClase}`}>
              {formatCurrency(montoAbonado)}
            </span>
            {/* <span className={`text-xs ${porcentajeColor}`}>
              {porcentaje.toFixed(0)}% del total
            </span> */}
          </div>
        </div>
      );
    },
    enableSorting: true,
  },
  {
    id: "usuario",
    accessorFn: (row) => formatUsuario(resolveUsuarioRaw(row)),
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <User className="w-4 h-4 text-purple-600" />
        <span className="font-semibold">Usuario</span>
      </div>
    ),
    cell: ({ row }) => {
      const usuario = formatUsuario(resolveUsuarioRaw(row?.original));
      return (
        <div className="inline-flex items-center gap-1.5 rounded-md bg-purple-50/70 px-1.5 py-0.5">
          <div className="w-6 h-6 bg-gradient-to-br from-purple-100 to-purple-200 rounded-full flex items-center justify-center">
            <span className="text-[10px] font-semibold text-purple-700">
              {(usuario || "U")[0].toUpperCase()}
            </span>
          </div>
          <span className="text-xs font-medium text-gray-700">
            {usuario}
          </span>
        </div>
      );
    },
    enableSorting: true,
  },
  {
    id: "actions",
    header: "Acciones",
    cell: ({ row }) => {
      return (
        <div className="flex items-center gap-2">
          <AutoFacturarButton venta={row.original} locale={window.location.pathname.split("/")[1] || "ar"} />
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-3 bg-red-50 border-red-200 text-red-700 hover:bg-red-100 hover:border-red-300 transition-all duration-200"
            title="Eliminar"
            onClick={(e) => {
              e.stopPropagation(); // Prevenir que se active el click de la fila
              window.dispatchEvent(
                new CustomEvent("deleteVenta", {
                  detail: { id: row.original.id },
                })
              );
            }}
          >
            <Trash2 className="w-4 h-4 mr-1" />
            Eliminar
          </Button>
        </div>
      );
    },
    enableSorting: false,
  },
];
