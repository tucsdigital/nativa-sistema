"use client";
/* =========================================================================================
   PÁGINA: NUEVA FACTURA MANUAL (Desde Cero)
   Formulario para emitir comprobantes − conectado con endpoints reales de AFIP:
   Auth WSAA → FECompUltimoAutorizado → FECAESolicitar
========================================================================================= */
import React, { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { db } from "@/lib/firebase";
import { collection, getDocs, addDoc, serverTimestamp, doc, updateDoc, query, where } from "firebase/firestore";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Icon } from "@iconify/react";
import { Loader2, ArrowLeft, Save, Receipt, User, Plus, Trash2, RefreshCw, CheckCircle2, AlertCircle } from "lucide-react";
import toast from "react-hot-toast";

const CBTE_TIPO_MAP = {
  "Factura A": 1,
  "Factura B": 6,
  "Factura C": 11,
  "Nota de Crédito A": 3,
  "Nota de Crédito B": 8,
  "Nota de Crédito C": 13,
};

const DOC_LABELS = {
  DNI: "DNI",
  CUIT: "CUIT",
  CUIL: "CUIL",
  Pasaporte: "Pasaporte",
};

const IVA_LABELS = {
  "Consumidor Final": "Consumidor Final",
  "Responsable Inscripto": "Responsable Inscripto",
  Monotributo: "Monotributo",
  Exento: "Exento",
};

const DOC_OPTIONS_BY_LETRA = {
  A: ["CUIT", "CUIL"],
  B: ["DNI", "CUIT", "CUIL", "Pasaporte"],
  C: ["DNI", "CUIT", "CUIL", "Pasaporte"],
};

const IVA_OPTIONS_BY_LETRA = {
  A: ["Responsable Inscripto"],
  B: ["Consumidor Final", "Responsable Inscripto", "Monotributo", "Exento"],
  C: ["Consumidor Final", "Monotributo", "Exento", "Responsable Inscripto"],
};

const getLetraComprobante = (tipo) => {
  if (typeof tipo !== "string") return "B";
  if (tipo.includes(" A")) return "A";
  if (tipo.includes(" C")) return "C";
  return "B";
};

const getFechaLocalISO = (baseDate = new Date()) => {
  const d = new Date(baseDate);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const getFechaSortValue = (value) => {
  const raw = String(value || "").trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const parsed = new Date(raw).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};

const FacturaManualCreatePage = () => {
  const router = useRouter();
  const params = useParams();
  const { lang } = params;

  // ── Estados de UI ──────────────────────────────────────────────────────────
  const [loadingClientes, setLoadingClientes] = useState(true);
  const [saving, setSaving] = useState(false);
  const [afipStep, setAfipStep] = useState(null); // null | 'auth' | 'ultimoNro' | 'solicitar'
  const [ultimoNro, setUltimoNro] = useState(null);
  const [afipError, setAfipError] = useState(null);
  const [afipResult, setAfipResult] = useState(null);

  // ── Estados del formulario ─────────────────────────────────────────────────
  const [clientes, setClientes] = useState([]);
  const [tipoComprobante, setTipoComprobante] = useState("Factura B");
  const [tipoComprobanteTouched, setTipoComprobanteTouched] = useState(false);
  const [puntoVenta, setPuntoVenta] = useState("0004");
  const [fechaEmision, setFechaEmision] = useState(getFechaLocalISO());
  const [conceptoGlobal, setConceptoGlobal] = useState("Productos");
  const [condicionVenta, setCondicionVenta] = useState("Contado");

  const [selectedClienteId, setSelectedClienteId] = useState("manual");
  const [condicionIva, setCondicionIva] = useState("Consumidor Final");
  const [tipoDocumento, setTipoDocumento] = useState("DNI");
  const [numeroDocumento, setNumeroDocumento] = useState("");
  const [razonSocial, setRazonSocial] = useState("");

  const [items, setItems] = useState([
    { id: Date.now().toString(), descripcion: "", cantidad: 1, precioUnitario: 0 },
  ]);

  const [ventaIdAsociada, setVentaIdAsociada] = useState("manual");
  const [numeroPedidoAsociado, setNumeroPedidoAsociado] = useState("MANUAL");
  
  // ── Datos para Nota de Crédito ─────────────────────────────────────────────
  const [cbteAsocPtoVta, setCbteAsocPtoVta] = useState("");
  const [cbteAsocNumero, setCbteAsocNumero] = useState("");
  
  const [facturasCliente, setFacturasCliente] = useState([]);
  const [loadingFacturasCliente, setLoadingFacturasCliente] = useState(false);
  const letraComprobante = getLetraComprobante(tipoComprobante);
  const allowedDocTypes = DOC_OPTIONS_BY_LETRA[letraComprobante] || DOC_OPTIONS_BY_LETRA.B;
  const allowedIvaValues = IVA_OPTIONS_BY_LETRA[letraComprobante] || IVA_OPTIONS_BY_LETRA.B;

  const sugerirTipoComprobante = (nextTipo) => {
    if (!tipoComprobanteTouched && nextTipo) {
      setTipoComprobante(nextTipo);
    }
  };

  const handleTipoComprobanteChange = (nextTipo) => {
    setTipoComprobanteTouched(true);
    setTipoComprobante(nextTipo);
  };

  useEffect(() => {
    if (!allowedDocTypes.includes(tipoDocumento)) {
      setTipoDocumento(allowedDocTypes[0]);
    }
    if (!allowedIvaValues.includes(condicionIva)) {
      setCondicionIva(allowedIvaValues[0]);
    }
  }, [tipoComprobante, allowedDocTypes, allowedIvaValues, tipoDocumento, condicionIva]);

  // ── Helper para lógica de tipos de documentos e IVA ──────────────────────
  const aplicarDatosCliente = (cliente) => {
    // Retrasar apenas los setters para evitar conflictos de batching de React en auto-completados
    setTimeout(() => {
      setRazonSocial(cliente.nombre || cliente.razonSocial || "");
      
      const docNum = cliente.cuit || cliente.numeroDocumento || cliente.documento || cliente.dni || "";
      const numClean = String(docNum).trim();
      setNumeroDocumento(numClean);
      
      const normalizarIva = (ivaStr) => {
         if (!ivaStr) return null;
         const s = String(ivaStr).toLowerCase();
         if (s.includes("inscripto")) return "Responsable Inscripto";
         if (s.includes("monotributo")) return "Monotributo";
         if (s.includes("exento")) return "Exento";
         if (s.includes("final")) return "Consumidor Final";
         return null;
      };

      const normalizarDoc = (docStr) => {
         if (!docStr) return null;
         const s = String(docStr).toUpperCase().replace(/\./g, "");
         if (s.includes("CUIT")) return "CUIT";
         if (s.includes("CUIL")) return "CUIL";
         if (s.includes("DNI")) return "DNI";
         if (s.includes("PASAPORTE")) return "Pasaporte";
         return null;
      };

      let mappedIva = normalizarIva(cliente.condicionIva);
      let mappedDoc = normalizarDoc(cliente.tipoDocumento);

      if (mappedIva && mappedDoc) {
        setTipoDocumento(mappedDoc);
        setCondicionIva(mappedIva);
        if (mappedDoc === "CUIT") {
          sugerirTipoComprobante("Factura A");
        } else {
          sugerirTipoComprobante(mappedIva === "Monotributo" || mappedIva === "Exento" ? "Factura C" : "Factura B");
        }
        return;
      }
      
      if (!numClean) {
        setTipoDocumento("DNI");
        setCondicionIva("Consumidor Final");
        sugerirTipoComprobante("Factura B");
        return;
      }
      
      const numStr = numClean.replace(/\D/g, "");
      
      if (numStr.startsWith("30") || numStr.startsWith("33") || numStr.startsWith("34")) {
        setTipoDocumento("CUIT");
        setCondicionIva(mappedIva || "Responsable Inscripto");
        sugerirTipoComprobante("Factura A");
      } else if (numStr.length === 11) {
        setTipoDocumento("CUIL");
        setCondicionIva(mappedIva || "Consumidor Final");
        sugerirTipoComprobante("Factura B");
      } else if (numStr.length >= 7 && numStr.length <= 8) {
        setTipoDocumento("DNI");
        setCondicionIva(mappedIva || "Consumidor Final");
        sugerirTipoComprobante("Factura B");
      } else {
        setTipoDocumento("DNI");
        setCondicionIva(mappedIva || "Consumidor Final");
        sugerirTipoComprobante("Factura B");
      }
    }, 50); // Timeout leve para permitir que el render inicial tome el componente Select
  };

  useEffect(() => {
    if (selectedClienteId && selectedClienteId !== "manual") {
      const fetchFacturas = async () => {
        try {
          setLoadingFacturasCliente(true);
          const q = query(
            collection(db, "facturas"),
            where("cliente.id", "==", selectedClienteId),
            where("estadoAFIP", "==", "Aprobado")
          );
          const snap = await getDocs(q);
          const facs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
          facs.sort((a, b) => getFechaSortValue(b.fechaEmision) - getFechaSortValue(a.fechaEmision));
          setFacturasCliente(facs);
        } catch(e) {
          console.error("Error obteniendo facturas del cliente", e);
        } finally {
          setLoadingFacturasCliente(false);
        }
      };
      fetchFacturas();
    } else {
      setFacturasCliente([]);
    }
  }, [selectedClienteId]);

  // ── Carga de clientes desde Firestore ──────────────────────────────────────
  useEffect(() => {
    const fetchClientes = async () => {
      try {
        const clientesSnap = await getDocs(collection(db, "clientes"));
        const fetchedClientes = clientesSnap.docs.map((d) => ({ ...d.data(), id: d.id }));
        fetchedClientes.sort((a, b) => (a.nombre || "").localeCompare(b.nombre || ""));
        setClientes(fetchedClientes);
      } catch (error) {
        console.error("Error fetching clientes:", error);
        toast.error("No se pudieron cargar los clientes");
      } finally {
        setLoadingClientes(false);
      }
    };
    fetchClientes();
  }, []);

  // ── Auto-complete invoice from Ventas ──────────────────────────────────────
  useEffect(() => {
    if (!loadingClientes) {
      const prefillStr = sessionStorage.getItem("facturaPrefill");
      if (prefillStr) {
        try {
          const venta = JSON.parse(prefillStr);
          sessionStorage.removeItem("facturaPrefill");
          
          if (venta.id) setVentaIdAsociada(venta.id);
          if (venta.numeroPedido) setNumeroPedidoAsociado(venta.numeroPedido);

          if (venta.cliente) {
             const found = clientes.find(c => c.id === venta.cliente.id || (c.cuit && c.cuit === venta.cliente.cuit));
             if (found) {
                setSelectedClienteId(found.id);
                aplicarDatosCliente(found);
             } else {
                aplicarDatosCliente(venta.cliente);
             }
          }
          
          const vItems = venta.productos || venta.items || [];
          if (vItems.length > 0) {
             setItems(vItems.map((it, idx) => ({
                 id: Date.now().toString() + idx,
                 descripcion: it.nombre || it.descripcion || "",
                 cantidad: it.cantidad || 1,
                 precioUnitario: it.precio || it.precioVenta || it.valorVenta || 0
             })));
          }
        } catch(e) {}
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingClientes, clientes]);

  // ── Handlers de formulario ─────────────────────────────────────────────────
  const handleClienteChange = (clienteId) => {
    setSelectedClienteId(clienteId);
    if (clienteId !== "manual") {
      const cliente = clientes.find((c) => c.id === clienteId);
      if (cliente) {
        aplicarDatosCliente(cliente);
      }
    } else {
      setRazonSocial("");
      setNumeroDocumento("");
      setTipoDocumento("DNI");
      setCondicionIva("Consumidor Final");
      sugerirTipoComprobante("Factura B");
    }
  };

  const addItem = () => {
    setItems([...items, { id: Date.now().toString(), descripcion: "", cantidad: 1, precioUnitario: 0 }]);
  };

  const updateItem = (id, field, value) => {
    setItems(items.map((item) => (item.id === id ? { ...item, [field]: value } : item)));
  };

  const removeItem = (id) => {
    if (items.length > 1) setItems(items.filter((item) => item.id !== id));
  };

  const calcularTotal = () =>
    items.reduce((acc, cur) => acc + Number(cur.cantidad || 0) * Number(cur.precioUnitario || 0), 0);

  // ── Flujo real de AFIP: Auth → FECompUltimoAutorizado → FECAESolicitar ────
  const handleSave = async (e) => {
    e.preventDefault();

    if (!puntoVenta || !numeroDocumento || !razonSocial) {
      toast.error("Por favor completá los campos obligatorios del receptor e invoice");
      return;
    }

    const numeroDocumentoLimpio = String(numeroDocumento || "").trim().replace(/\D/g, "");
    const tipoDocEsTributario = tipoDocumento === "CUIT" || tipoDocumento === "CUIL";

    if (letraComprobante === "A") {
      if (!["CUIT", "CUIL"].includes(tipoDocumento)) {
        toast.error("Para comprobantes A el tipo de documento debe ser CUIT o CUIL.");
        return;
      }
      if (condicionIva !== "Responsable Inscripto") {
        toast.error("Para comprobantes A la condición IVA del receptor debe ser Responsable Inscripto.");
        return;
      }
    }

    if (tipoDocEsTributario && numeroDocumentoLimpio.length !== 11) {
      toast.error("CUIT/CUIL debe tener 11 dígitos.");
      return;
    }
    if (tipoDocumento === "DNI" && (numeroDocumentoLimpio.length < 7 || numeroDocumentoLimpio.length > 8)) {
      toast.error("DNI inválido. Debe tener 7 u 8 dígitos.");
      return;
    }
    if (tipoDocumento === "Pasaporte" && String(numeroDocumento || "").trim().length < 3) {
      toast.error("Pasaporte inválido.");
      return;
    }

    const esNotaCredito = tipoComprobante.includes("Nota de Crédito");
    if (esNotaCredito && (!cbteAsocPtoVta || !cbteAsocNumero)) {
      toast.error("Para emitir una Nota de Crédito es obligatorio ingresar el Punto de Venta y Número del comprobante original.");
      return;
    }

    const invalidItems = items.some((i) => !i.descripcion.trim() || Number(i.precioUnitario) <= 0);
    if (invalidItems) {
      toast.error("Todos los ítems deben tener descripción y un precio mayor a 0");
      return;
    }

    setSaving(true);
    setAfipError(null);
    setAfipResult(null);
    setUltimoNro(null);

    try {
      const subtotalItems = calcularTotal();
      const tieneDescuentoContado = condicionVenta === "Contado";
      const baseTotal = tieneDescuentoContado ? subtotalItems * 0.9 : subtotalItems;

      const esFacturaC = tipoComprobante.includes("C");
      
      const impTotal = parseFloat(baseTotal.toFixed(2));
      const impNeto = esFacturaC ? impTotal : parseFloat((baseTotal / 1.21).toFixed(2));
      const impIVA = esFacturaC ? 0 : parseFloat((impTotal - impNeto).toFixed(2));

      // ── Paso 1: Auth WSAA ────────────────────────────────────────────────
      setAfipStep("auth");
      const authResp = await fetch("/api/afip/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ service: "wsfe" }),
      });
      const authData = await authResp.json();

      if (!authData.success) {
        setAfipError("Error de autenticación WSAA: " + (authData.details || authData.error));
        return;
      }

      const { token, sign } = authData.data;

      // ── Paso 2: FECompUltimoAutorizado ───────────────────────────────────
      setAfipStep("ultimoNro");
      const cbteTipo = CBTE_TIPO_MAP[tipoComprobante] ?? 6;
      const ptoVta = Number(String(puntoVenta).replace(/\D/g, ""));
      if (!Number.isFinite(ptoVta) || ptoVta <= 0) {
        setAfipError("Punto de venta inválido.");
        return;
      }

      const ultimoResp = await fetch("/api/afip/facturas/FECompUltimoAutorizado", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, sign, PtoVta: ptoVta, CbteTipo: cbteTipo }),
      });
      const ultimoData = await ultimoResp.json();

      if (!ultimoData.success) {
        setAfipError("Error en FECompUltimoAutorizado: " + (ultimoData.error || "Error desconocido"));
        return;
      }

      const cbteNro = ultimoData.data?.CbteNro ?? 0;
      setUltimoNro(cbteNro);

      // ── Paso 3: FECAESolicitar con datos del formulario ──────────────────
      setAfipStep("solicitar");

      const fecaeResp = await fetch("/api/afip/facturas/FECAESolicitar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          sign,
          CbteNro: cbteNro,
          tipoComprobante,
          puntoVenta: ptoVta,
          conceptoGlobal,
          tipoDocumento,
          numeroDocumento,
          condicionIva,
          impTotal, // Calculado en baseTotal
          impNeto,
          impIVA,
          cbteAsocPtoVta: esNotaCredito ? cbteAsocPtoVta : undefined,
          cbteAsocNumero: esNotaCredito ? cbteAsocNumero : undefined,
        }),
      });
      const fecaeData = await fecaeResp.json();

      if (!fecaeData.success) {
        setAfipError(fecaeData.error + (fecaeData.details ? ": " + fecaeData.details : ""));
        return;
      }

      setAfipResult(fecaeData);

      // ── Extraer CAE de la respuesta ──────────────────────────────────────
      const detResp =
        fecaeData.data?.FECAESolicitarResult?.FeDetResp?.FECAEDetResponse?.[0] ??
        fecaeData.data?.FECAESolicitarResult?.FeDetResp?.FECAEDetResponse;
      const cabResp = fecaeData.data?.FECAESolicitarResult?.FeCabResp;
      const aprobado = cabResp?.Resultado === "A";

      if (!aprobado) {
        const errores = fecaeData.data?.FECAESolicitarResult?.Errors?.Err;
        const obs = detResp?.Observaciones?.Obs;
        
        let msg = "";
        if (errores) {
          msg += (Array.isArray(errores) ? errores : [errores]).map((e) => `[Global ${e.Code}] ${e.Msg}`).join(" | ");
        }
        if (obs) {
          msg += (msg ? " | " : "") + (Array.isArray(obs) ? obs : [obs]).map((o) => `[Motivo ${o.Code}] ${o.Msg}`).join(" | ");
        }
        
        if (!msg) msg = "AFIP rechazó el comprobante sin motivo especificado";
        
        setAfipError(msg);
        return;
      }

      const cae = detResp?.CAE;
      const vencimientoCae = detResp?.CAEFchVto;
      const numeroComprobante = String(fecaeData.numeroCbte ?? cbteNro + 1).padStart(8, "0");

      // ── Guardar en Firestore (SDK cliente, igual que proveedores) ─────────────
      await addDoc(collection(db, "facturas"), {
        ventaId: ventaIdAsociada,
        numeroPedido: numeroPedidoAsociado,
        tipoComprobante,
        puntoVenta: String(ptoVta).padStart(4, "0"),
        numeroComprobante,
        cae,
        vencimientoCae,
        fechaEmision,
        concepto: conceptoGlobal,
        condicionVenta,
        cliente: {
          id: selectedClienteId !== "manual" ? selectedClienteId : null,
          razonSocial,
          tipoDocumento,
          numeroDocumento,
          condicionIva,
          domicilio: selectedClienteId !== "manual" ? (clientes.find(c => c.id === selectedClienteId)?.direccion || "") : "",
        },
        montos: { 
          subtotal: subtotalItems, 
          total: impTotal, 
          neto: impNeto, 
          iva: impIVA,
          descuentoContado: tieneDescuentoContado ? (subtotalItems * 0.1) : 0
        },
        items: items.map((item) => ({
          nombre: item.descripcion,
          cantidad: Number(item.cantidad),
          precio: Number(item.precioUnitario),
          subtotal: Number(item.cantidad) * Number(item.precioUnitario),
        })),
        estadoAFIP: "Aprobado",
        fechaCreacion: serverTimestamp(),
      });

      // Actualizar el estado de la venta vinculada
      if (ventaIdAsociada !== "manual") {
         const docRef = doc(db, "ventas", ventaIdAsociada);
         await updateDoc(docRef, { 
             facturaVinculada: numeroComprobante, 
             estadoAFIP: "Facturado", 
             estadoPago: "pagado",
             estadoFacturacion: "facturado",
             fechaFacturacion: serverTimestamp(),
         });
      }

      toast.success(
        <div className="flex flex-col gap-1">
          <p className="font-bold text-gray-900">¡Facturación aprobada por ARCA!</p>
          <p className="text-sm text-gray-700">Comprobante N°: <strong>{numeroComprobante}</strong></p>
          <p className="text-sm text-gray-700">CAE: <strong>{cae}</strong></p>
          <p className="text-sm text-gray-700">Vto CAE: <strong>{vencimientoCae}</strong></p>
        </div>,
        { duration: 10000 }
      );

      router.push(`/${lang}/facturacion`);
    } catch (err) {
      console.error("Error guardando factura:", err);
      setAfipError("Error interno: " + err.message);
    } finally {
      setSaving(false);
      setAfipStep(null);
    }
  };

  // ── Loading inicial ────────────────────────────────────────────────────────
  if (loadingClientes) {
    return (
      <div className="flex justify-center items-center h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  const baseTotal = calcularTotal();

  return (
    <div className="max-w-5xl mx-auto py-8 px-4 font-sans">
      {/* Header */}
      <div className="flex items-center gap-4 mb-8">
        <Button
          variant="outline"
          size="icon"
          onClick={() => router.push(`/${lang}/facturacion`)}
          className="rounded-full w-10 h-10 shadow-sm"
        >
          <ArrowLeft className="w-5 h-5 text-gray-600" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Nueva Factura Manual</h1>
          <p className="text-gray-500 mt-1">Crea un comprobante independiente de una venta existente</p>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-8">

        {/* ── Datos Comprobante ─────────────────────────────────────────── */}
        <Card className="rounded-2xl border-0 shadow-xl overflow-hidden">
          <CardHeader className="bg-gradient-to-r from-blue-50 to-indigo-50 border-b border-gray-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
                <Receipt className="w-5 h-5 text-blue-600" />
              </div>
              <CardTitle className="text-xl text-gray-900">Datos Comprobante (ARCA)</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <div className="space-y-2">
              <Label>Tipo de Comprobante *</Label>
              <Select value={tipoComprobante} onValueChange={handleTipoComprobanteChange}>
                <SelectTrigger>
                  <SelectValue placeholder="Seleccionar tipo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Factura A">Factura A</SelectItem>
                  <SelectItem value="Factura B">Factura B</SelectItem>
                  <SelectItem value="Factura C">Factura C</SelectItem>
                  <SelectItem value="Nota de Crédito A">Nota de Crédito A</SelectItem>
                  <SelectItem value="Nota de Crédito B">Nota de Crédito B</SelectItem>
                  <SelectItem value="Nota de Crédito C">Nota de Crédito C</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Punto de Venta *</Label>
              <Input
                value={puntoVenta}
                onChange={(e) => setPuntoVenta(e.target.value)}
                placeholder="0004"
                maxLength={4}
              />
            </div>

            <div className="space-y-2">
              <Label>Número de Comprobante</Label>
              <Input
                disabled
                value="Automático (AFIP)"
                className="bg-gray-100 text-gray-500 font-medium"
              />
            </div>

            <div className="space-y-2">
              <Label>Fecha de Emisión *</Label>
              <Input
                type="date"
                value={fechaEmision}
                onChange={(e) => setFechaEmision(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>Concepto Global *</Label>
              <Select value={conceptoGlobal} onValueChange={setConceptoGlobal}>
                <SelectTrigger>
                  <SelectValue placeholder="Seleccionar" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Productos">Productos</SelectItem>
                  <SelectItem value="Servicios">Servicios</SelectItem>
                  <SelectItem value="Productos y Servicios">Productos y Servicios</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Condición de Venta *</Label>
              <Select value={condicionVenta} onValueChange={setCondicionVenta}>
                <SelectTrigger>
                  <SelectValue placeholder="Seleccionar" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Contado">Contado</SelectItem>
                  <SelectItem value="Transferencia">Transferencia</SelectItem>
                  <SelectItem value="Cheque">Cheque</SelectItem>
                  <SelectItem value="Cuenta Corriente">Cuenta Corriente</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Campos condicionales para Nota de Crédito */}
            {tipoComprobante.includes("Nota de Crédito") && (
              <div className="space-y-2 col-span-1 md:col-span-2 lg:col-span-1 border border-purple-100 bg-purple-50/50 p-3 rounded-xl shadow-inner">
                <Label className="text-purple-800">Comprobante Original Afectado *</Label>
                
                {selectedClienteId === "manual" ? (
                  <div className="flex flex-col gap-2 mt-2">
                    <p className="text-xs text-orange-600 bg-orange-50 p-1.5 rounded">
                      Selecciona un cliente arriba para ver sus facturas o ingresá los datos manuales:
                    </p>
                    <div className="flex gap-2">
                      <Input
                        value={cbteAsocPtoVta}
                        onChange={(e) => setCbteAsocPtoVta(e.target.value)}
                        placeholder="Pto. Ej: 0001"
                        className="w-1/3 bg-white"
                        maxLength={5}
                      />
                      <Input
                        value={cbteAsocNumero}
                        onChange={(e) => setCbteAsocNumero(e.target.value)}
                        placeholder="Número Ej: 123456"
                        className="w-2/3 bg-white"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="mt-2">
                    {loadingFacturasCliente ? (
                      <div className="flex items-center gap-2 text-sm text-gray-500">
                        <Loader2 className="w-4 h-4 animate-spin" /> Cargando facturas...
                      </div>
                    ) : (
                      <Select 
                        value={cbteAsocNumero ? `${cbteAsocPtoVta}-${cbteAsocNumero}` : ""} 
                         onValueChange={(val) => {
                            const [pto, nro] = val.split("-");
                            setCbteAsocPtoVta(pto);
                            setCbteAsocNumero(nro);
                            
                            // Pre-completar ítems si existen en la factura original
                            const fac = facturasCliente.find(f => f.puntoVenta === pto && f.numeroComprobante === nro);
                            if (fac && fac.items && fac.items.length > 0) {
                               setItems(fac.items.map((it, idx) => ({
                                  id: Date.now().toString() + idx,
                                  descripcion: it.nombre || it.descripcion || "",
                                  cantidad: it.cantidad || 1,
                                  precioUnitario: it.precio || 0
                               })));
                               toast.success("Items de factura original cargados");
                            }
                         }}
                      >
                        <SelectTrigger className="bg-white">
                          <SelectValue placeholder="Seleccionar Factura Aprobada" />
                        </SelectTrigger>
                        <SelectContent>
                          {facturasCliente.length === 0 ? (
                            <SelectItem value="none" disabled>No se encontraron facturas</SelectItem>
                          ) : (
                            facturasCliente.map(f => (
                              <SelectItem key={f.id} value={`${f.puntoVenta}-${f.numeroComprobante}`}>
                                {f.tipoComprobante} {f.puntoVenta}-{f.numeroComprobante} (${Number(f.montos?.total || 0).toLocaleString("es-AR")})
                              </SelectItem>
                            ))
                          )}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                )}
                <p className="text-xs text-purple-600 mt-1.5">Obligatorio por AFIP para Notas de Crédito</p>
              </div>
            )}

          </CardContent>
        </Card>

        {/* ── Datos del Receptor ───────────────────────────────────────── */}
        <Card className="rounded-2xl border-0 shadow-xl overflow-hidden">
          <CardHeader className="bg-gradient-to-r from-emerald-50 to-teal-50 border-b border-gray-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-emerald-100 rounded-lg flex items-center justify-center">
                <User className="w-5 h-5 text-emerald-600" />
              </div>
              <CardTitle className="text-xl text-gray-900">Datos del Receptor</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="p-6">
            <div className="mb-6 space-y-2">
              <Label>Auto-completar desde Cliente Existente</Label>
              <Select value={selectedClienteId} onValueChange={handleClienteChange}>
                <SelectTrigger className="w-full max-w-md bg-white">
                  <SelectValue placeholder="Selecciona un cliente o ingresa manualmente" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="manual" className="font-semibold text-blue-600">
                    -- Ingresar Datos Manualmente --
                  </SelectItem>
                  {clientes.map((cliente) => (
                    <SelectItem key={cliente.id} value={cliente.id}>
                      {cliente.nombre} {cliente.cuit ? `(CUIT: ${cliente.cuit})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-gray-100">
              <div className="space-y-2">
                <Label>Razón Social / Nombre y Apellido *</Label>
                <Input
                  value={razonSocial}
                  onChange={(e) => setRazonSocial(e.target.value)}
                  placeholder="Nombre del cliente"
                />
              </div>

              <div className="space-y-2">
                <Label>Condición frente al IVA *</Label>
                <Select value={condicionIva} onValueChange={setCondicionIva} disabled={allowedIvaValues.length === 1}>
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccionar condición" />
                  </SelectTrigger>
                  <SelectContent>
                    {allowedIvaValues.map((iva) => (
                      <SelectItem key={iva} value={iva}>{IVA_LABELS[iva]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-gray-500">
                  {letraComprobante === "A" ? "Para comprobantes A se requiere Responsable Inscripto." : "Las opciones cambian según el tipo de comprobante."}
                </p>
              </div>

              <div className="space-y-2">
                <Label>Tipo de Documento *</Label>
                <Select
                  value={tipoDocumento}
                  onValueChange={(val) => {
                    setTipoDocumento(val);
                    if (val === "CUIT") sugerirTipoComprobante("Factura A");
                    if (val === "DNI") sugerirTipoComprobante("Factura B");
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="DNI, CUIT..." />
                  </SelectTrigger>
                  <SelectContent>
                    {allowedDocTypes.map((docType) => (
                      <SelectItem key={docType} value={docType}>{DOC_LABELS[docType]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-gray-500">
                  {letraComprobante === "A" ? "Para comprobantes A solo se admite CUIT/CUIL." : "El tipo de documento se valida en base al comprobante elegido."}
                </p>
              </div>

              <div className="space-y-2">
                <Label>Número de Documento *</Label>
                <Input
                  value={numeroDocumento}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNumeroDocumento(val);
                    const cleanVal = val.trim().replace(/\D/g, "");
                    let nextDoc = null;
                    let nextIva = null;
                    let nextTipo = null;

                    if (cleanVal.startsWith("30") || cleanVal.startsWith("33") || cleanVal.startsWith("34")) {
                      nextDoc = "CUIT";
                      nextIva = "Responsable Inscripto";
                      nextTipo = "Factura A";
                    } else if ((cleanVal.startsWith("20") || cleanVal.startsWith("23") || cleanVal.startsWith("24") || cleanVal.startsWith("27")) && cleanVal.length === 11) {
                      nextDoc = "CUIL";
                      nextIva = "Consumidor Final";
                      nextTipo = "Factura B";
                    } else if (cleanVal.length === 11) {
                      nextDoc = "CUIT";
                      nextIva = "Responsable Inscripto";
                      nextTipo = "Factura A";
                    } else if (cleanVal.length >= 7) {
                      nextDoc = "DNI";
                      nextIva = "Consumidor Final";
                      nextTipo = "Factura B";
                    }

                    if (nextDoc && allowedDocTypes.includes(nextDoc)) {
                      setTipoDocumento(nextDoc);
                    }
                    if (nextIva && allowedIvaValues.includes(nextIva)) {
                      setCondicionIva(nextIva);
                    }
                    if (nextTipo) {
                      sugerirTipoComprobante(nextTipo);
                    }
                  }}
                  placeholder={tipoDocumento === "Pasaporte" ? "Número de pasaporte" : "Número sin guiones"}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ── Conceptos a Facturar ─────────────────────────────────────── */}
        <Card className="rounded-2xl border-0 shadow-xl overflow-hidden">
          <CardHeader className="bg-gradient-to-r from-purple-50 to-pink-50 border-b border-gray-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-purple-100 rounded-lg flex items-center justify-center">
                <Icon icon="heroicons:cube" className="w-5 h-5 text-purple-600" />
              </div>
              <CardTitle className="text-xl text-gray-900">Conceptos a Facturar</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="p-6 space-y-4">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col sm:flex-row gap-4 items-end bg-gray-50 p-4 rounded-xl border border-gray-100"
              >
                <div className="w-full sm:flex-1 space-y-2">
                  <Label>Descripción *</Label>
                  <Input
                    value={item.descripcion}
                    onChange={(e) => updateItem(item.id, "descripcion", e.target.value)}
                    placeholder="Nombre del producto o servicio"
                  />
                </div>
                <div className="w-full sm:w-24 space-y-2">
                  <Label>Cantidad</Label>
                  <Input
                    type="number"
                    min="1"
                    value={item.cantidad}
                    onChange={(e) => updateItem(item.id, "cantidad", e.target.value)}
                  />
                </div>
                <div className="w-full sm:w-36 space-y-2">
                  <Label>Precio Unit. ($)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={item.precioUnitario}
                    onChange={(e) => updateItem(item.id, "precioUnitario", e.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-10 w-10 text-red-500 hover:text-red-700 hover:bg-red-50"
                  onClick={() => removeItem(item.id)}
                  disabled={items.length === 1}
                >
                  <Trash2 className="w-5 h-5" />
                </Button>
              </div>
            ))}

            <Button
              type="button"
              variant="outline"
              className="mt-2 text-purple-700 border-purple-200 hover:bg-purple-50"
              onClick={addItem}
            >
              <Plus className="w-4 h-4 mr-2" />
              Agregar Concepto
            </Button>

            <div className="flex justify-end pt-6 border-t border-gray-100 mt-6">
              <div className="text-right flex flex-col items-end gap-2">
                
                {!tipoComprobante.includes("C") && (
                  <>
                    <div className="flex justify-between items-center bg-gray-50 border border-gray-100 rounded-lg px-4 py-2 w-64">
                      <div className="text-gray-500 text-sm font-medium">Neto Gravado</div>
                      <div className="text-gray-900 font-bold">${(baseTotal / 1.21).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                    </div>
                    <div className="flex justify-between items-center bg-gray-50 border border-gray-100 rounded-lg px-4 py-2 w-64">
                      <div className="text-gray-500 text-sm font-medium">IVA 21%</div>
                      <div className="text-gray-900 font-bold">${(baseTotal - (baseTotal / 1.21)).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                    </div>
                  </>
                )}
                
                <div className="text-gray-500 text-sm font-medium mb-1 mt-2">TOTAL FACTURA {condicionVenta === "Contado" && "(10% Desc. Aplicado)"}</div>
                <div className="text-3xl font-bold rounded-xl bg-purple-50 text-purple-900 px-6 py-3 border border-purple-100">
                  ${(condicionVenta === "Contado" ? baseTotal * 0.9 : baseTotal).toLocaleString("es-AR", { minimumFractionDigits: 2 })}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ── Indicador de pasos AFIP (visible mientras se procesa) ────── */}
        {saving && (
          <Card className="rounded-2xl border border-blue-100 bg-blue-50/60 shadow-md">
            <CardContent className="py-5 px-6">
              <p className="text-sm font-semibold text-blue-800 mb-3">Procesando con AFIP / ARCA...</p>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <div className={`flex items-center gap-1.5 ${afipStep === "auth" ? "text-blue-700 font-semibold" : "text-gray-400"}`}>
                  {afipStep === "auth" ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <span className="w-3.5 h-3.5 rounded-full bg-green-400 inline-block" />}
                  1. Auth WSAA
                </div>
                <span className="text-gray-300">→</span>
                <div className={`flex items-center gap-1.5 ${afipStep === "ultimoNro" ? "text-blue-700 font-semibold" : afipStep === "solicitar" ? "text-gray-400" : "text-gray-300"}`}>
                  {afipStep === "ultimoNro" ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                  2. Último Autorizado
                  {ultimoNro !== null && <span className="font-mono text-xs bg-green-100 text-green-700 px-1.5 py-0.5 rounded ml-1">N°{ultimoNro}</span>}
                </div>
                <span className="text-gray-300">→</span>
                <div className={`flex items-center gap-1.5 ${afipStep === "solicitar" ? "text-blue-700 font-semibold" : "text-gray-300"}`}>
                  {afipStep === "solicitar" ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                  3. Solicitar CAE
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── Error de AFIP ─────────────────────────────────────────────── */}
        {afipError && (
          <Card className="rounded-2xl border border-red-200 bg-red-50 shadow-md">
            <CardContent className="py-5 px-6 flex gap-3 items-start">
              <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-red-700 text-sm">Error AFIP</p>
                <p className="text-sm text-red-600 mt-1 break-all">{afipError}</p>
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── Botones ──────────────────────────────────────────────────── */}
        <div className="flex justify-end gap-4 pt-4">
          <Button
            type="button"
            variant="outline"
            className="px-6 py-6 text-base font-semibold rounded-xl"
            onClick={() => router.push(`/${lang}/facturacion`)}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={saving}
            className="px-8 py-6 text-base font-semibold rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-lg"
          >
            {saving ? (
              <>
                <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                Procesando...
              </>
            ) : (
              <>
                <Save className="w-5 h-5 mr-2" />
                Registrar Factura Manual
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
};

export default FacturaManualCreatePage;
