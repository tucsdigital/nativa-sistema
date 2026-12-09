"use client";
import React, { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useParams } from "next/navigation";
import { addDoc, collection, doc, getDoc, getDocs, limit, orderBy, query, runTransaction, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/provider/auth.provider";
import {
  applyVentaStockDeltas,
  computeVentaStockDeltas,
  validateVentaStockProducts,
} from "@/lib/ventas-stock";

const FormularioVentaPresupuesto = dynamic(
  () => import("@/components/ventas/FormularioVentaPresupuesto").then((m) => ({ default: m.FormularioVentaPresupuesto })),
  {
    ssr: false,
    loading: () => (
      <div className="flex items-center justify-center min-h-[400px] rounded-2xl bg-default-100/50 animate-pulse" aria-hidden />
    ),
  }
);

function parseVentaNumero(value) {
  const raw = String(value || "").trim();
  const m = raw.match(/^VENTA-(\d+)$/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

async function ensureVentasCounterUpToDate(nowIso) {
  const counterRef = doc(db, "counters", "ventasNumero");
  const counterSnap = await getDoc(counterRef);
  const counterLast = counterSnap.exists() ? Number(counterSnap.data()?.last || 0) : 0;

  let maxFromVentas = 0;
  try {
    const ventasSnap = await getDocs(
      query(collection(db, "ventas"), orderBy("numeroPedido", "desc"), limit(50))
    );
    for (const d of ventasSnap.docs) {
      const n = parseVentaNumero(d.data()?.numeroPedido);
      if (n && n > maxFromVentas) maxFromVentas = n;
    }
  } catch {}

  const desired = Math.max(counterLast, maxFromVentas);
  if (!counterSnap.exists() || desired !== counterLast) {
    await setDoc(counterRef, { last: desired, updatedAt: nowIso }, { merge: true });
  }
}

export default function CreateVentaPage() {
  const router = useRouter();
  const params = useParams();
  const { lang } = params;
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (formData) => {
    setLoading(true);
    try {
      const nowIso = new Date().toISOString();
      await ensureVentasCounterUpToDate(nowIso);

      const venta = {
        ...formData,
        fechaCreacion: nowIso,
        vendedor: user?.email || "Usuario no identificado",
        tipo: "venta",
      };
      const cleanVenta = JSON.parse(
        JSON.stringify(venta, (k, v) => (v === undefined ? undefined : v))
      );
      const { missingProducts } = await validateVentaStockProducts({
        db,
        lines: cleanVenta.productos,
      });
      if (missingProducts.length > 0) {
        const detalle = missingProducts
          .map((p) => p.productoNombre || p.productoId)
          .slice(0, 5)
          .join(", ");
        throw new Error(
          `No se pudo crear la venta. Hay productos inexistentes en catálogo: ${detalle}${
            missingProducts.length > 5 ? ", ..." : ""
          }`
        );
      }
      const counterRef = doc(db, "counters", "ventasNumero");
      const created = await runTransaction(db, async (tx) => {
        const counterSnap = await tx.get(counterRef);
        const last = counterSnap.exists() ? Number(counterSnap.data()?.last || 0) : 0;
        const next = last + 1;
        const numeroPedido = `VENTA-${String(next).padStart(5, "0")}`;
        tx.set(counterRef, { last: next, updatedAt: nowIso }, { merge: true });

        const ventaRef = doc(collection(db, "ventas"));
        tx.set(ventaRef, { ...cleanVenta, numeroPedido });
        return { id: ventaRef.id, numeroPedido };
      });

      const ventaId = created.id;
      const numeroPedido = created.numeroPedido;
      const ventaFinal = { ...cleanVenta, numeroPedido };
      const deltas = computeVentaStockDeltas({
        previousLines: [],
        nextLines: ventaFinal.productos,
      });
      await applyVentaStockDeltas({
        db,
        deltas,
        referencia: "venta",
        referenciaId: ventaId,
        numeroPedido,
        usuario: user?.email || "Sistema",
        observacionesSalida: "Salida por venta",
      });

      // Crear envío si corresponde
      if (ventaFinal.tipoEnvio) {
        const direccionResuelta =
          ventaFinal.tipoEnvio !== "retiro_local"
            ? ventaFinal.usarDireccionCliente === false
              ? ventaFinal.direccionEnvio
              : ventaFinal.cliente?.direccion
            : undefined;
        const localidadResuelta =
          ventaFinal.tipoEnvio !== "retiro_local"
            ? ventaFinal.usarDireccionCliente === false
              ? ventaFinal.localidadEnvio
              : ventaFinal.cliente?.localidad
            : undefined;
        const envio = {
          ventaId,
          clienteId: ventaFinal.clienteId,
          cliente: ventaFinal.cliente,
          fechaCreacion: new Date().toISOString(),
          fechaEntrega: ventaFinal.fechaEntrega,
          rangoHorario: ventaFinal.rangoHorario,
          estado: "pendiente",
          vendedor: user?.email || "Usuario no identificado",
          direccionEnvio: direccionResuelta,
          localidadEnvio: localidadResuelta,
          tipoEnvio: ventaFinal.tipoEnvio,
          costoEnvio: parseFloat(ventaFinal.costoEnvio) || 0,
          numeroFactura: ventaFinal.numeroFactura,
          numeroRemito: ventaFinal.numeroRemito,
          numeroPedido: ventaFinal.numeroPedido,
          totalVenta: ventaFinal.total,
          productos: ventaFinal.productos,
          cantidadTotal: ventaFinal.productos.reduce((acc, p) => acc + p.cantidad, 0),
          historialEstados: [
            {
              estado: "pendiente",
              fecha: new Date().toISOString(),
              comentario: "Envío creado automáticamente desde la venta",
            },
          ],
          observaciones: ventaFinal.observaciones,
          instruccionesEspeciales: "",
          fechaActualizacion: new Date().toISOString(),
          creadoPor: "sistema",
        };
        const cleanEnvio = Object.fromEntries(
          Object.entries(envio).filter(([_, v]) => v !== undefined)
        );
        await addDoc(collection(db, "envios"), cleanEnvio);
      }

      router.push(`/${lang}/ventas/${ventaId}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="py-6">
      <FormularioVentaPresupuesto tipo="venta" onClose={() => {}} onSubmit={handleSubmit} />
    </div>
  );
}
