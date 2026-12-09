"use client";
/* =========================================================================================
   PÁGINA: GENERAR FACTURA DESDE VENTA EXISTENTE
   Formulario que pre-carga los productos y cliente de una venta seleccionada para facturarla.
========================================================================================= */
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { db } from "@/lib/firebase";
import { Icon } from "@iconify/react";
import { addDoc, collection, doc, getDoc, serverTimestamp, updateDoc } from "firebase/firestore";
import { ArrowLeft, Building2, Loader2, Plus, Receipt, Save, Trash2 } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";

const CBTE_TIPO_MAP = {
  "Factura A": 1,
  "Factura B": 6,
  "Factura C": 11,
  "Nota de Crédito A": 3,
  "Nota de Crédito B": 8,
  "Nota de Crédito C": 13,
};

const getFechaLocalISO = (baseDate = new Date()) => {
  const d = new Date(baseDate);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const FacturaCreatePage = () => {
  const router = useRouter();
  const params = useParams();
  const { lang, id } = params;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ventaData, setVentaData] = useState(null);

  const [tipoComprobante, setTipoComprobante] = useState("Factura B");
  const [puntoVenta, setPuntoVenta] = useState("0004");
  const [numeroComprobante, setNumeroComprobante] = useState("");
  const [fechaEmision, setFechaEmision] = useState(getFechaLocalISO());
  const [concepto, setConcepto] = useState("Productos");
  const [condicionIva, setCondicionIva] = useState("Consumidor Final");
  const [tipoDocumento, setTipoDocumento] = useState("DNI");
  const [numeroDocumento, setNumeroDocumento] = useState("");
  const [razonSocial, setRazonSocial] = useState("");

  const [items, setItems] = useState([
    { id: Date.now().toString(), descripcion: "", cantidad: 1, precioUnitario: 0 }
  ]);

  useEffect(() => {
    const fetchVenta = async () => {
      try {
        if (!id) return;
        const ventaRef = doc(db, "ventas", id);
        const ventaSnap = await getDoc(ventaRef);

        if (ventaSnap.exists()) {
          const data = ventaSnap.data();
          setVentaData({ ...data, id: ventaSnap.id });

          if (data.cliente) {
            setRazonSocial(data.cliente.nombre || "");
            if (data.cliente.cuit) {
              setTipoDocumento("CUIT");
              setNumeroDocumento(data.cliente.cuit);
              setCondicionIva("Responsable Inscripto");
              // Solo sugerir Factura A si no está en otra cosa (o estaba en default B)
              if (tipoComprobante === "Factura B") {
                setTipoComprobante("Factura A");
              }
            } else if (data.cliente.documento) {
              setTipoDocumento("DNI");
              setNumeroDocumento(data.cliente.documento);
            }
          }

          if (data.productos && data.productos.length > 0) {
            setItems(data.productos.map((p, idx) => ({
              id: Date.now().toString() + idx,
              descripcion: p.nombre || p.descripcion || "",
              cantidad: p.cantidad || 1,
              precioUnitario: p.precio || p.precioVenta || 0
            })));
          } else if (data.items && data.items.length > 0) {
            setItems(data.items.map((p, idx) => ({
              id: Date.now().toString() + idx,
              descripcion: p.nombre || p.descripcion || "",
              cantidad: p.cantidad || 1,
              precioUnitario: p.precio || p.precioVenta || 0
            })));
          }
        } else {
          toast.error("Venta no encontrada");
          router.push(`/${lang}/facturacion`);
        }
      } catch (error) {
        console.error("Error fetching venta:", error);
        toast.error("Error al cargar los datos de la venta");
      } finally {
        setLoading(false);
      }
    };

    fetchVenta();
  }, [id, lang, router]);

  const addItem = () => {
    setItems([...items, { id: Date.now().toString(), descripcion: "", cantidad: 1, precioUnitario: 0 }]);
  };

  const updateItem = (itemId, field, value) => {
    setItems(items.map(item => item.id === itemId ? { ...item, [field]: value } : item));
  };

  const removeItem = (itemId) => {
    if (items.length > 1) {
      setItems(items.filter(item => item.id !== itemId));
    }
  };

  const calcularTotal = () => {
    return items.reduce((acc, current) => {
      return acc + (Number(current.cantidad || 0) * Number(current.precioUnitario || 0));
    }, 0);
  };

  const handleSave = async (e) => {
    e.preventDefault();

    if (!puntoVenta || !numeroDocumento || !razonSocial) {
      toast.error("Por favor completa los campos obligatorios");
      return;
    }

    const invalidItems = items.some(i => !i.descripcion.trim() || Number(i.precioUnitario) <= 0);
    if (invalidItems) {
      toast.error("Todos los ítems conceptuales deben tener descripción y un precio mayor a 0");
      return;
    }

    try {
      setSaving(true);

      // Usamos el total real de la venta (ya tiene descuento aplicado)
      // Si no existe en ventaData, caemos al calculado desde los ítems
      const totalFinal = ventaData?.total !== undefined ? Number(ventaData.total) : calcularTotal();

      const ptoVta = Number(String(puntoVenta).replace(/\D/g, ""));
      if (!Number.isFinite(ptoVta) || ptoVta <= 0) {
        toast.error("Punto de venta inválido");
        return;
      }
      const cbteTipo = CBTE_TIPO_MAP[tipoComprobante] ?? 6;
      const esFacturaC = tipoComprobante.includes(" C");

      const netoFinal = esFacturaC ? Number(totalFinal.toFixed(2)) : Number((totalFinal / 1.21).toFixed(2));
      const ivaFinal = esFacturaC ? 0 : Number((totalFinal - netoFinal).toFixed(2));

      const authResp = await fetch("/api/afip/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ service: "wsfe" }),
      });
      const authData = await authResp.json();
      if (!authData.success) {
        toast.error(authData.details || authData.error || "Error de autenticación AFIP");
        return;
      }

      const ultimoResp = await fetch("/api/afip/facturas/FECompUltimoAutorizado", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: authData.data.token,
          sign: authData.data.sign,
          PtoVta: ptoVta,
          CbteTipo: cbteTipo,
        }),
      });
      const ultimoData = await ultimoResp.json();
      if (!ultimoData.success) {
        toast.error(ultimoData.error || "No se pudo obtener último comprobante");
        return;
      }

      const cbteNro = ultimoData.data?.CbteNro ?? 0;
      const fecaeResp = await fetch("/api/afip/facturas/FECAESolicitar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: authData.data.token,
          sign: authData.data.sign,
          CbteNro: cbteNro,
          tipoComprobante,
          puntoVenta: ptoVta,
          conceptoGlobal: concepto,
          tipoDocumento,
          numeroDocumento,
          condicionIva,
          impTotal: totalFinal,
          impNeto: netoFinal,
          impIVA: ivaFinal,
        }),
      });
      const fecaeData = await fecaeResp.json();
      if (!fecaeData.success) {
        toast.error(fecaeData.error || "AFIP rechazó el comprobante");
        return;
      }

      const detResp =
        fecaeData.data?.FECAESolicitarResult?.FeDetResp?.FECAEDetResponse?.[0] ??
        fecaeData.data?.FECAESolicitarResult?.FeDetResp?.FECAEDetResponse;
      const aprobado = fecaeData.data?.FECAESolicitarResult?.FeCabResp?.Resultado === "A";
      if (!aprobado) {
        const obs = detResp?.Observaciones?.Obs;
        const detalles = (Array.isArray(obs) ? obs : obs ? [obs] : [])
          .map((o) => `[${o.Code}] ${o.Msg}`)
          .join(" | ");
        toast.error(detalles || "AFIP rechazó el comprobante");
        return;
      }

      const cae = detResp?.CAE;
      const vencimientoCae = detResp?.CAEFchVto;
      const nroAfip = fecaeData.numeroCbte ?? cbteNro + 1;
      const numeroComprobanteFormateado = String(nroAfip).padStart(8, "0");
      setNumeroComprobante(numeroComprobanteFormateado);

      const facturaData = {
        ventaId: id,
        numeroPedido: ventaData?.numeroPedido || "",
        tipoComprobante,
        puntoVenta: String(ptoVta).padStart(4, "0"),
        numeroComprobante: numeroComprobanteFormateado,
        cae,
        vencimientoCae,
        fechaEmision,
        concepto,
        cliente: {
          razonSocial,
          tipoDocumento,
          numeroDocumento,
          condicionIva,
          domicilio: (ventaData?.usarDireccionCliente === false ? ventaData?.direccionEnvio : null) || ventaData?.cliente?.direccion || ""
        },
        montos: {
          subtotal: totalFinal,
          total: totalFinal,
          neto: netoFinal,
          iva: ivaFinal,
        },
        items: items.map(item => ({
          nombre: item.descripcion,
          cantidad: Number(item.cantidad),
          precio: Number(item.precioUnitario),
          subtotal: Number(item.cantidad) * Number(item.precioUnitario)
        })),
        fechaCreacion: serverTimestamp(),
        estadoAFIP: "Aprobado"
      };

      await addDoc(collection(db, "facturas"), facturaData);

      const ventaRef = doc(db, "ventas", id);
      await updateDoc(ventaRef, {
        estadoFacturacion: "facturado",
        estadoAFIP: "Facturado",
        estadoPago: "pagado",
        facturaVinculada: numeroComprobanteFormateado,
        fechaFacturacion: serverTimestamp(),
      });

      toast.success(
        <div className="flex flex-col gap-1">
          <p className="font-bold text-gray-900">¡Facturación aprobada por ARCA!</p>
          <p className="text-sm text-gray-700">Comprobante N°: <strong>{numeroComprobanteFormateado}</strong></p>
          <p className="text-sm text-gray-700">CAE: <strong>{cae}</strong></p>
          <p className="text-sm text-gray-700">Vto CAE: <strong>{vencimientoCae}</strong></p>
        </div>,
        { duration: 10000 }
      );
      router.push(`/${lang}/facturacion`);

    } catch (error) {
      console.error("Error guardando factura:", error);
      toast.error("Hubo un error al guardar la factura");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto py-8 px-4 font-sans">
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
          <h1 className="text-3xl font-bold text-gray-900">Generar Factura</h1>
          <p className="text-gray-500 mt-1">
            Venta Ref: <span className="font-semibold text-gray-700">{ventaData?.numeroPedido || id.slice(-8)}</span>
          </p>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-8">

        <Card className="rounded-2xl border-0 shadow-xl overflow-hidden">
          <CardHeader className="bg-gradient-to-r from-blue-50 to-indigo-50 border-b border-gray-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
                <Receipt className="w-5 h-5 text-blue-600" />
              </div>
              <div>
                <CardTitle className="text-xl text-gray-900">Datos del Comprobante (ARCA)</CardTitle>
                <CardDescription>Información requerida para la facturación electrónica</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <div className="space-y-2">
              <Label>Tipo de Comprobante *</Label>
              <Select value={tipoComprobante} onValueChange={setTipoComprobante}>
                <SelectTrigger>
                  <SelectValue placeholder="Seleccionar tipo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Factura A">Factura A</SelectItem>
                  <SelectItem value="Factura B">Factura B</SelectItem>
                  <SelectItem value="Factura C">Factura C</SelectItem>
                  <SelectItem value="Nota de Crédito A">Nota de Crédito A</SelectItem>
                  <SelectItem value="Nota de Crédito B">Nota de Crédito B</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Punto de Venta *</Label>
              <Input
                disabled
                value="Automático (Según CUIT)"
                className="bg-gray-100 text-gray-500 font-medium"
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
              <Label>Concepto *</Label>
              <Select value={concepto} onValueChange={setConcepto}>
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
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-0 shadow-xl overflow-hidden">
          <CardHeader className="bg-gradient-to-r from-emerald-50 to-teal-50 border-b border-gray-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-emerald-100 rounded-lg flex items-center justify-center">
                <Building2 className="w-5 h-5 text-emerald-600" />
              </div>
              <div>
                <CardTitle className="text-xl text-gray-900">Datos del Receptor</CardTitle>
                <CardDescription>Información fiscal del cliente</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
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
              <Select value={condicionIva} onValueChange={setCondicionIva}>
                <SelectTrigger>
                  <SelectValue placeholder="Seleccionar condición" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Consumidor Final">Consumidor Final</SelectItem>
                  <SelectItem value="Responsable Inscripto">Responsable Inscripto</SelectItem>
                  <SelectItem value="Monotributo">Monotributo</SelectItem>
                  <SelectItem value="Exento">Exento</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Tipo de Documento *</Label>
              <Select value={tipoDocumento} onValueChange={setTipoDocumento}>
                <SelectTrigger>
                  <SelectValue placeholder="DNI, CUIT..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DNI">DNI</SelectItem>
                  <SelectItem value="CUIT">CUIT</SelectItem>
                  <SelectItem value="CUIL">CUIL</SelectItem>
                  <SelectItem value="Pasaporte">Pasaporte</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Número de Documento *</Label>
              <Input
                value={numeroDocumento}
                onChange={(e) => setNumeroDocumento(e.target.value)}
                placeholder="Número sin guiones"
              />
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-0 shadow-xl overflow-hidden">
          <CardHeader className="bg-gradient-to-r from-purple-50 to-pink-50 border-b border-gray-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-purple-100 rounded-lg flex items-center justify-center">
                <Icon icon="heroicons:cube" className="w-5 h-5 text-purple-600" />
              </div>
              <div>
                <CardTitle className="text-xl text-gray-900">Conceptos a Facturar</CardTitle>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-6 space-y-4">
            {items.map((item, index) => (
              <div key={item.id} className="flex flex-col sm:flex-row gap-4 items-end bg-gray-50 p-4 rounded-xl border border-gray-100">
                <div className="w-full sm:flex-1 space-y-2">
                  <Label>Descripción *</Label>
                  <Input
                    value={item.descripcion}
                    onChange={(e) => updateItem(item.id, 'descripcion', e.target.value)}
                    placeholder="Nombre del producto o servicio"
                  />
                </div>
                <div className="w-full sm:w-24 space-y-2">
                  <Label>Cantidad</Label>
                  <Input
                    type="number"
                    min="1"
                    value={item.cantidad}
                    onChange={(e) => updateItem(item.id, 'cantidad', e.target.value)}
                  />
                </div>
                <div className="w-full sm:w-36 space-y-2">
                  <Label>Precio Unit. ($)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={item.precioUnitario}
                    onChange={(e) => updateItem(item.id, 'precioUnitario', e.target.value)}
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
              <div className="text-right">
                <div className="text-gray-500 text-sm font-medium mb-1">TOTAL FACTURA</div>
                <div className="text-3xl font-bold rounded-xl bg-purple-50 text-purple-900 px-6 py-3 border border-purple-100">
                  ${calcularTotal().toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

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
                Guardando...
              </>
            ) : (
              <>
                <Save className="w-5 h-5 mr-2" />
                Registrar Factura
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
};

export default FacturaCreatePage;
