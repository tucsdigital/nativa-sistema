/**
 * Mappers para transformar datos de venta/presupuesto a RemitoModel
 */

import { RemitoModel, RemitoItemModel } from "./models";
import {
  buildNumeroComprobante,
  formatFechaLocal,
  calcularFechaVencimiento,
  safeText,
} from "./formatters";
// @ts-ignore - módulo JS sin tipos
import { computeLineBase, computeLineSubtotal, computeTotals } from "../../../lib/pricing";

function toFiniteNumber(value: any, fallback: number = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function resolveTotalesDocumento(data: any, items: any[]) {
  const totalesCalculados = computeTotals(items);
  const subtotalBrutoGuardado = Number(data?.subtotal);
  const subtotalBruto =
    Number.isFinite(subtotalBrutoGuardado) && subtotalBrutoGuardado >= 0
      ? subtotalBrutoGuardado
      : totalesCalculados.subtotal || 0;

  const descuentoExtraMonto = Math.max(0, toFiniteNumber(data?.descuentoExtraMonto, 0));
  const descuentoTotalGuardado = Number(data?.descuentoTotal);
  const descuentoTotalBase =
    Number.isFinite(descuentoTotalGuardado) && descuentoTotalGuardado >= 0
      ? descuentoTotalGuardado
      : Math.max(0, (totalesCalculados.descuentoTotal || 0) + descuentoExtraMonto);

  const descuentoEfectivoGuardado = Number(data?.descuentoEfectivo);
  const descuentoEfectivo =
    Number.isFinite(descuentoEfectivoGuardado) && descuentoEfectivoGuardado >= 0
      ? descuentoEfectivoGuardado
      : 0;

  const costoEnvio =
    data?.costoEnvio !== undefined &&
    data?.costoEnvio !== "" &&
    !isNaN(Number(data?.costoEnvio))
      ? Number(data.costoEnvio)
      : 0;

  const totalCalculado =
    subtotalBruto - descuentoTotalBase - descuentoEfectivo + costoEnvio;
  const totalGuardado = Number(data?.total);
  const totalFinal =
    Number.isFinite(totalGuardado) && totalGuardado >= 0
      ? totalGuardado
      : totalCalculado;

  const descuentoInferidoDesdeTotal = Math.max(
    0,
    subtotalBruto - (totalFinal - costoEnvio + descuentoEfectivo)
  );

  const breakdownCuadraConGuardado =
    Math.abs(
      subtotalBruto - descuentoTotalBase - descuentoEfectivo + costoEnvio - totalFinal
    ) < 0.5;

  const descuentoTotal = breakdownCuadraConGuardado
    ? descuentoTotalBase
    : descuentoInferidoDesdeTotal;

  return {
    subtotalBruto,
    descuentoTotal,
    descuentoEfectivo,
    costoEnvio,
    totalFinal,
  };
}

/**
 * Mapea productos a items del remito
 */
function mapItems(productos: any[] | undefined): RemitoItemModel[] {
  if (!Array.isArray(productos) || productos.length === 0) {
    return [];
  }

  return productos.map((p) => {
    const cantidad = Number(p.cantidad) || 1;
    const nombre = safeText(p.nombre || p.detalle, "Producto sin nombre");
    const detalleRaw = p.detalleItem || p.detalleProducto || p.detalle || "";
    const detalle = safeText(detalleRaw, "");
    const nota = safeText(p.nota, "");

    // Calcular precios usando el mismo motor de la app
    let precioUnitario = 0;
    let subtotal = 0;
    let descuento = Number(p.descuento) || 0;

    // Para productos de categoría "Eventual", calcular directamente
    if (p.categoria === "Eventual") {
      precioUnitario = Number(p.precio) || 0;
      subtotal = precioUnitario * cantidad;
    } else {
      // Para otros productos, usar computeLineSubtotal
      subtotal = computeLineSubtotal({
        precio: p.precio,
        cantidad: p.cantidad,
        descuento: p.descuento,
        subcategoria: p.subcategoria,
        subCategoria: p.subCategoria,
        nombre: p.nombre,
        descripcion: p.descripcion,
        alto: p.alto,
        ancho: p.ancho,
        largo: p.largo,
        precioPorPie: p.precioPorPie,
        unidadMedida: p.unidadMedida,
        categoria: p.categoria,
      });
      precioUnitario = cantidad > 0 ? subtotal / cantidad : subtotal;
    }

    return {
      nombre,
      detalle: detalle || undefined,
      nota: nota || undefined,
      cantidad,
      precioUnitario,
      descuento,
      subtotal,
      categoria: p.categoria,
      subcategoria: p.subcategoria || p.subCategoria,
    };
  });
}

/**
 * Mapea una venta a RemitoModel
 */
export function mapVentaToRemito(venta: any): RemitoModel {
  const cliente = venta.cliente || {};
  const items = Array.isArray(venta.productos) ? venta.productos : venta.items || [];
  const {
    subtotalBruto,
    descuentoTotal,
    descuentoEfectivo,
    costoEnvio,
    totalFinal: totalVenta,
  } = resolveTotalesDocumento(venta, items);

  // Calcular pagos alineado con la pantalla de "Información de Pagos"
  const pagosArray = Array.isArray(venta.pagos) ? venta.pagos : [];
  const montoAbonadoRaw =
    pagosArray.length > 0
      ? pagosArray.reduce((sum: number, p: any) => sum + (Number(p.monto) || 0), 0)
      : Number(venta.montoAbonado || 0);
  const montoAbonado =
    pagosArray.length > 0
      ? montoAbonadoRaw
      : Math.max(0, Math.min(totalVenta, montoAbonadoRaw));
  const saldoPendiente = Math.max(0, totalVenta - montoAbonado);

  // Usar el estadoPago de la BD si existe; si no, recalcular igual que en la página de ventas
  const estadoPago = venta.estadoPago
    ? venta.estadoPago
    : (() => {
        const montoAbonadoReal =
          pagosArray.length > 0
            ? pagosArray.reduce((sum: number, p: any) => sum + (Number(p.monto) || 0), 0)
            : Number(venta.montoAbonado || 0);

        return montoAbonadoReal >= (totalVenta || 0)
          ? "pagado"
          : montoAbonadoReal > 0
          ? "parcial"
          : "pendiente";
      })();

  // Determinar envío
  const tieneEnvio = Boolean(venta.tipoEnvio);
  const direccionEnvio = tieneEnvio
    ? venta.tipoEnvio !== "retiro_local"
      ? venta.usarDireccionCliente === false
      ? venta.direccionEnvio
      : cliente.direccion
      : undefined
    : undefined;
  const localidadEnvio = tieneEnvio
    ? venta.tipoEnvio !== "retiro_local"
      ? venta.usarDireccionCliente === false
      ? venta.localidadEnvio
      : cliente.localidad
      : undefined
    : undefined;

  return {
    numero: buildNumeroComprobante(venta.numeroPedido, venta.id),
    fecha: formatFechaLocal(venta.fecha),
    tipo: "venta",
    empresa: {
      nombre: "Nativa",
      direccion: "Villa Lynch, Buenos Aires",
      telefono: "11 2178-1148",
      web: "www.nativarevestimientos.com.ar",
      // Logo específico para impresión (mejor legibilidad)
      logoUrl: "/nativa_logo_impresion.jpeg",
    },
    cliente: {
      nombre: safeText(cliente.nombre, "Consumidor Final"),
      cuit: cliente.cuit,
      direccion: cliente.direccion,
      telefono: cliente.telefono,
      email: cliente.email,
      partido: cliente.partido,
      barrio: cliente.barrio,
      localidad: cliente.localidad,
    },
    envio: tieneEnvio
      ? {
          tipoEnvio: venta.tipoEnvio,
          direccion: direccionEnvio,
          localidad: localidadEnvio,
          fechaEntrega: venta.fechaEntrega ? formatFechaLocal(venta.fechaEntrega) : undefined,
          rangoHorario: venta.rangoHorario,
          costoEnvio: costoEnvio > 0 ? costoEnvio : undefined,
        }
      : undefined,
    items: mapItems(items),
    totales: {
      subtotal: subtotalBruto,
      descuentoTotal,
      descuentoEfectivo: descuentoEfectivo > 0 ? descuentoEfectivo : undefined,
      costoEnvio: costoEnvio > 0 ? costoEnvio : 0,
      total: totalVenta,
    },
    pagos: {
      total: totalVenta,
      montoAbonado,
      saldoPendiente,
      estadoPago,
      pagos: pagosArray.map((p: any) => ({
        fecha: formatFechaLocal(p.fecha),
        metodo: p.metodo || "-",
        monto: Number(p.monto) || 0,
      })),
    },
    observaciones: venta.observaciones,
    formaPago: venta.formaPago,
    vendedor: venta.vendedor,
  };
}

/**
 * Mapea un presupuesto a RemitoModel
 */
export function mapPresupuestoToRemito(presupuesto: any): RemitoModel {
  const cliente = presupuesto.cliente || {};
  const items = Array.isArray(presupuesto.productos) ? presupuesto.productos : [];
  const {
    subtotalBruto,
    descuentoTotal,
    costoEnvio,
    totalFinal,
  } = resolveTotalesDocumento(presupuesto, items);

  // Determinar envío
  const tieneEnvio = Boolean(presupuesto.tipoEnvio);
  const direccionEnvio = tieneEnvio
    ? presupuesto.tipoEnvio !== "retiro_local"
      ? presupuesto.usarDireccionCliente === false
      ? presupuesto.direccionEnvio
      : cliente.direccion
      : undefined
    : undefined;
  const localidadEnvio = tieneEnvio
    ? presupuesto.tipoEnvio !== "retiro_local"
      ? presupuesto.usarDireccionCliente === false
      ? presupuesto.localidadEnvio
      : cliente.localidad
      : undefined
    : undefined;

  return {
    numero: buildNumeroComprobante(presupuesto.numeroPedido, presupuesto.id),
    fecha: formatFechaLocal(presupuesto.fecha),
    tipo: "presupuesto",
    fechaVencimiento: presupuesto.fecha
      ? formatFechaLocal(calcularFechaVencimiento(presupuesto.fecha, 7))
      : undefined,
    empresa: {
      nombre: "Nativa",
      direccion: "Villa Lynch, Buenos Aires",
      telefono: "11 2178-1148",
      web: "www.nativarevestimientos.com.ar",
      // Logo específico para impresión (mejor legibilidad)
      logoUrl: "/nativa_logo_impresion.jpeg",
    },
    cliente: {
      nombre: safeText(cliente.nombre, "Consumidor Final"),
      cuit: cliente.cuit,
      direccion: cliente.direccion,
      telefono: cliente.telefono,
      email: cliente.email,
      partido: cliente.partido,
      barrio: cliente.barrio,
      localidad: cliente.localidad,
    },
    envio: tieneEnvio
      ? {
          tipoEnvio: presupuesto.tipoEnvio,
          direccion: direccionEnvio,
          localidad: localidadEnvio,
          fechaEntrega: presupuesto.fechaEntrega
            ? formatFechaLocal(presupuesto.fechaEntrega)
            : undefined,
          rangoHorario: presupuesto.rangoHorario,
          costoEnvio: costoEnvio > 0 ? costoEnvio : undefined,
        }
      : undefined,
    items: mapItems(items),
    totales: {
      subtotal: subtotalBruto,
      descuentoTotal,
      costoEnvio: costoEnvio > 0 ? costoEnvio : 0,
      total: totalFinal,
    },
    observaciones: presupuesto.observaciones,
    formaPago: presupuesto.formaPago,
    vendedor: presupuesto.vendedor,
  };
}
