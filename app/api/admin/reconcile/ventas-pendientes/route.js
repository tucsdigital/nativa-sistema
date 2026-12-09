import { NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit as fsLimit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  where,
} from "firebase/firestore";

function withCors(resp) {
  const headers = new Headers(resp.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Methods", "POST,OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Api-Key");
  return new NextResponse(resp.body, { status: resp.status, headers });
}

export function OPTIONS() {
  return withCors(new NextResponse(null, { status: 204 }));
}

function isAuthorizedApiKey(headers) {
  const apiKeyHeader = String(headers.get("X-Api-Key") || "").trim();
  const expected = String(process.env.RECONCILE_API_KEY || "").trim();
  const fallback = String(process.env.EXTERNAL_API_API_KEY || "").trim();
  const devLocal = String(process.env.TU_RECONCILE_API_KEY || "").trim();
  if (!apiKeyHeader) return false;
  if (expected && apiKeyHeader === expected) return true;
  if (fallback && apiKeyHeader === fallback) return true;
  if (devLocal && apiKeyHeader === devLocal) return true;
  return false;
}

function toDateSafe(value) {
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
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

function isWithinInclusive(date, start, end) {
  if (!(date instanceof Date) || isNaN(date.getTime())) return false;
  if (!(start instanceof Date) || isNaN(start.getTime())) return false;
  if (!(end instanceof Date) || isNaN(end.getTime())) return false;
  return date.getTime() >= start.getTime() && date.getTime() <= end.getTime();
}

function parseNumberLoose(value) {
  if (value === null || value === undefined) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const raw = String(value).trim();
  if (!raw) return 0;
  let s = raw.replace(/\s+/g, "").replace(/[^\d,.-]/g, "");
  if (!s) return 0;
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    const lastComma = s.lastIndexOf(",");
    const lastDot = s.lastIndexOf(".");
    if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (hasComma) {
    s = s.replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function normalizeEstadoPago(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "pagado") return "pagado";
  if (raw === "parcial") return "parcial";
  return "pendiente";
}

function resolveOrderIdFromVenta(venta) {
  return (
    venta?.idExterno ||
    venta?.orderId ||
    venta?.external_reference ||
    venta?.externalReference ||
    null
  );
}

function resolvePaymentIdFromVentaOrOrder({ venta, order }) {
  const candidates = [
    order?.paymentId,
    order?.payment_id,
    order?.payment?.id,
    order?.extras?.paymentId,
    venta?.paymentId,
    venta?.payment_id,
    venta?.mercadoPago?.paymentId,
    venta?.mercadoPago?.payment_id,
    venta?.mpPaymentId,
  ];
  const v = candidates.find((x) => String(x || "").trim());
  return v ? String(v).trim() : null;
}

function resolveMpAccessToken() {
  return (
    process.env.MERCADOPAGO_ACCESS_TOKEN ||
    process.env.MP_ACCESS_TOKEN ||
    process.env.MERCADO_PAGO_ACCESS_TOKEN ||
    ""
  ).trim();
}

async function fetchMercadoPagoPayment(paymentId) {
  const token = resolveMpAccessToken();
  if (!token) return { ok: false, error: "mp_access_token_missing" };
  const url = `https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`;
  const resp = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    cache: "no-store",
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok) {
    return { ok: false, error: "mp_fetch_failed", status: resp.status, data };
  }
  return { ok: true, data };
}

function derivePagoFromMp({ mpPayment, ventaTotal }) {
  const status = String(mpPayment?.status || "").toLowerCase();
  const amount = parseNumberLoose(mpPayment?.transaction_amount);
  const refunded = parseNumberLoose(mpPayment?.transaction_amount_refunded);
  const netAmount = Math.max(0, amount - refunded);

  if (status === "approved") {
    if (netAmount >= ventaTotal && ventaTotal > 0) return { estadoPago: "pagado", monto: ventaTotal, mpStatus: status };
    if (netAmount > 0) return { estadoPago: "parcial", monto: netAmount, mpStatus: status };
    return { estadoPago: "pendiente", monto: 0, mpStatus: status };
  }
  if (["rejected", "cancelled", "refunded", "charged_back"].includes(status)) {
    return { estadoPago: "pendiente", monto: 0, mpStatus: status };
  }
  return { estadoPago: "pendiente", monto: 0, mpStatus: status || "unknown" };
}

function deriveEstadoFromOrder(order) {
  const paymentStatus = String(order?.paymentStatus || "").trim().toLowerCase();
  const status = String(order?.status || "").trim().toLowerCase();
  if (paymentStatus === "approved" || status === "success") return "pagado";
  if (status === "partial") return "parcial";
  return "pendiente";
}

function buildPagoEntry({ metodo, monto, fecha, referencia, paymentId, status }) {
  return {
    metodo: String(metodo || "").trim() || "reconcile",
    monto: Number(monto || 0),
    fecha: fecha || new Date().toISOString(),
    referencia: referencia || null,
    paymentId: paymentId || null,
    status: status || null,
  };
}

function hasItems(order) {
  return Array.isArray(order?.items) && order.items.length > 0;
}

function resolveOrderKey(order) {
  return String(order?.orderId || order?.id || "").trim();
}

function shouldIncludeOrder({ order, sinceDate, onlyPending }) {
  const createdAt = toDateSafe(order?.createdAt);
  if (createdAt && createdAt < sinceDate) return false;
  if (!onlyPending) return true;
  return deriveEstadoFromOrder(order) === "pendiente";
}

async function findOrderByOrderId(db, orderId) {
  if (!orderId) return null;
  const byId = await getDoc(doc(db, "orders", String(orderId)));
  if (byId.exists()) return { id: byId.id, ...byId.data() };

  const snap = await getDocs(
    query(collection(db, "orders"), where("orderId", "==", String(orderId)), fsLimit(1))
  );
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { id: d.id, ...d.data() };
}

async function findVentaByExternalId(db, orderId) {
  if (!orderId) return null;
  const snap = await getDocs(
    query(collection(db, "ventas"), where("idExterno", "==", String(orderId)), fsLimit(1))
  );
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { id: d.id, ...d.data() };
}

async function findVentaByField(db, { field, value }) {
  if (!field || value === undefined || value === null) return null;
  const v = String(value).trim();
  if (!v) return null;
  const snap = await getDocs(
    query(collection(db, "ventas"), where(field, "==", v), fsLimit(1))
  );
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { id: d.id, ...d.data() };
}

async function findVentaByOrderLoose(db, order) {
  const orderId = resolveOrderKey(order);
  if (!orderId) return { venta: null, match: null };

  const byExternalId = await findVentaByExternalId(db, orderId);
  if (byExternalId) return { venta: byExternalId, match: "ventas.idExterno" };

  const candidates = [
    { field: "orderId", value: orderId },
    { field: "external_reference", value: orderId },
    { field: "externalReference", value: orderId },
  ];
  for (const c of candidates) {
    // eslint-disable-next-line no-await-in-loop
    const found = await findVentaByField(db, c);
    if (found) return { venta: found, match: `ventas.${c.field}` };
  }

  const numeroPedido = String(order?.ventaNumeroPedido || order?.ventaNumero || "").trim();
  if (numeroPedido) {
    const byNumero = await findVentaByField(db, { field: "numeroPedido", value: numeroPedido });
    if (byNumero) return { venta: byNumero, match: "ventas.numeroPedido" };
  }

  return { venta: null, match: null };
}

function parseVentaNumero(value) {
  const raw = String(value || "").trim();
  const m = raw.match(/^VENTA-(\d+)$/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

async function ensureVentasCounterUpToDate(db, nowIso) {
  const counterRef = doc(db, "counters", "ventasNumero");
  const counterSnap = await getDoc(counterRef);
  const counterLast = counterSnap.exists() ? Number(counterSnap.data()?.last || 0) : 0;

  let maxFromVentas = 0;
  try {
    const ventasSnap = await getDocs(
      query(collection(db, "ventas"), orderBy("numeroPedido", "desc"), fsLimit(50))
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

  return desired;
}

async function createVentaFromOrder({ db, order, dryRun, dryRunNumberGen, nowIso }) {
  const orderId = String(order?.orderId || order?.id || "").trim();
  if (!orderId) return { ok: false, error: "orderId_missing" };

  const existing = await findVentaByExternalId(db, orderId);
  if (existing) return { ok: true, status: "already_exists", ventaId: existing.id, numeroPedido: existing.numeroPedido || null };

  const createdAtIso = String(order?.createdAt || new Date().toISOString());
  const fechaLegible = (() => {
    const d = toDateSafe(createdAtIso) || new Date();
    return (
      d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }) +
      " " +
      d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false })
    );
  })();

  const items = Array.isArray(order?.items) ? order.items : [];
  const subtotal = items.reduce((acc, it) => acc + parseNumberLoose(it?.price) * parseNumberLoose(it?.quantity), 0);
  const shipping = parseNumberLoose(order?.shippingPrice ?? order?.deliveryInfo?.shippingPrice);
  const total = parseNumberLoose(order?.total);
  const estadoPago = deriveEstadoFromOrder(order);

  const baseVentaDoc = {
    estadoPago,
    total,
    subtotal,
    descuentos: 0,
    descuentoTotal: 0,
    descuentoEfectivo: 0,
    totalSinEfectivo: Math.max(0, subtotal + shipping),
    totalConEfectivo: null,
    motivoPendiente: order?.pendingReason || order?.extras?.pendingReason || null,
    fecha: fechaLegible,
    fechaEntrega: null,
    formaPago: order?.paymentMethod || order?.extras?.paymentMethod || "",
    vendedor: "ecommerce",
    cliente: {
      email: order?.customerInfo?.email || order?.userId || "",
      nombre: order?.customerInfo?.nombre || "",
      telefono: order?.customerInfo?.telefono || "",
      direccion: order?.deliveryInfo?.direccion || "",
    },
    productos: items.map((it) => ({
      id: it?.id || "",
      nombre: it?.name || "",
      cantidad: parseNumberLoose(it?.quantity) || 0,
      precio: parseNumberLoose(it?.price) || 0,
      unidad: it?.unidad || it?.unidadMedida || it?.unit || "",
      unidadMedida: it?.unidadMedida || it?.unidad || it?.unit || "",
      categoria: it?.category || "",
      imagen: "",
      alto: it?.alto || 0,
      ancho: it?.ancho || 0,
      largo: it?.largo || 0,
    })),
    estadoEnvio: "pendiente",
    direccionEnvio: order?.deliveryInfo?.direccion || "",
    transportista: "",
    tipoEnvio: "domicilio",
    costoEnvio: shipping,
    fechaEntregaEnvio: null,
    origen: "ecommerce_externo",
    creadoEn: createdAtIso,
    fechaCreacion: createdAtIso,
    actualizadoEn: nowIso,
    idExterno: orderId,
  };

  if (dryRun) {
    const numeroPedido = dryRunNumberGen ? dryRunNumberGen.next() : null;
    const ventaDocPreview = numeroPedido ? { ...baseVentaDoc, numeroPedido } : baseVentaDoc;
    return {
      ok: true,
      status: "dry_run_created",
      numeroPedido,
      ventaDocPreview,
      ventasExternalPreview: {
        orderId,
        ventaId: "<new>",
        numeroPedido,
      },
    };
  }

  const counterRef = doc(db, "counters", "ventasNumero");
  const ventaExternalRef = doc(db, "ventasExternal", orderId);
  const orderDocId = String(order?.id || orderId);
  const orderRef = doc(db, "orders", orderDocId);

  const res = await runTransaction(db, async (tx) => {
    const extSnap = await tx.get(ventaExternalRef);
    if (extSnap.exists()) {
      const linked = extSnap.data() || {};
      return {
        ok: true,
        status: "already_exists",
        ventaId: linked.ventaId || null,
        numeroPedido: linked.numeroPedido || null,
      };
    }

    const counterSnap = await tx.get(counterRef);
    const last = counterSnap.exists() ? Number(counterSnap.data()?.last || 0) : 0;
    const next = last + 1;
    const numeroPedido = `VENTA-${String(next).padStart(5, "0")}`;

    tx.set(counterRef, { last: next, updatedAt: nowIso }, { merge: true });

    const ventaRef = doc(collection(db, "ventas"));
    tx.set(ventaRef, { ...baseVentaDoc, numeroPedido });

    tx.set(
      ventaExternalRef,
      { orderId, ventaId: ventaRef.id, numeroPedido, createdAt: nowIso, reconciledAt: nowIso, source: "reconcile" },
      { merge: true }
    );
    tx.set(orderRef, { ventaId: ventaRef.id, ventaNumeroPedido: numeroPedido, updatedAt: nowIso, ventaSyncError: null }, { merge: true });

    return { ok: true, status: "created", ventaId: ventaRef.id, numeroPedido };
  });

  return res;
}

export async function POST(request) {
  const headers = request.headers || new Headers();
  try {
    if (!isAuthorizedApiKey(headers)) {
      return withCors(NextResponse.json({ success: false, error: "unauthorized" }, { status: 401 }));
    }

    const body = await request.json().catch(() => ({}));
    const nowIso = new Date().toISOString();
    const now = new Date();
    const monthStartIso = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0)).toISOString();
    const action = String(body?.action || "reconcile").trim();
    const since = String(body?.since || monthStartIso).trim();
    const dryRun = body?.dryRun !== undefined ? Boolean(body.dryRun) : true;
    const limit = Number(body?.limit || 200);
    const includeOrdersBackfill = body?.includeOrdersBackfill !== undefined ? Boolean(body.includeOrdersBackfill) : true;
    const reportOnly = body?.reportOnly !== undefined ? Boolean(body.reportOnly) : true;
    const onlyPendingOrders = body?.onlyPendingOrders !== undefined ? Boolean(body.onlyPendingOrders) : false;
    const windowStart = body?.windowStart ? String(body.windowStart).trim() : null;
    const windowEnd = body?.windowEnd ? String(body.windowEnd).trim() : null;

    const sinceDate = toDateSafe(since) || new Date("2026-05-26T00:00:00.000Z");

    const summary = {
      action,
      since,
      dryRun,
      limit,
      includeOrdersBackfill,
      reportOnly,
      onlyPendingOrders,
      scannedVentas: 0,
      scannedOrders: 0,
      updatedVentas: 0,
      createdVentasFromOrders: 0,
      missingVentasFromOrders: 0,
      ordersWithVentaSyncError: 0,
      ordersWithVentaExternalLink: 0,
      rollbackPlanned: 0,
      rollbackDeletedVentas: 0,
      rollbackDeletedVentasExternal: 0,
      rollbackUpdatedOrders: 0,
      skipped: 0,
      errors: 0,
      updates: [],
    };
    let dryRunNumberGen = null;
    if (action !== "rollback_outside_window") {
      const last = await ensureVentasCounterUpToDate(db, nowIso);
      if (dryRun) {
        let cur = Number(last) || 0;
        dryRunNumberGen = {
          next: () => {
            cur += 1;
            return `VENTA-${String(cur).padStart(5, "0")}`;
          },
        };
      }
    }

    if (action === "rollback_outside_window") {
      const start = toDateSafe(windowStart);
      const end = toDateSafe(windowEnd);
      if (!start || !end) {
        return withCors(
          NextResponse.json(
            {
              success: false,
              error: "missing_window_range",
              details: "Se requiere windowStart y windowEnd (ISO o fecha parseable)",
            },
            { status: 400 }
          )
        );
      }

      const extSnap = await getDocs(
        query(
          collection(db, "ventasExternal"),
          where("source", "==", "reconcile"),
          fsLimit(Math.max(1, Math.min(500, limit)))
        )
      );

      summary.scannedOrders = extSnap.size;
      for (const d of extSnap.docs) {
        const ext = d.data() || {};
        const orderId = String(ext.orderId || d.id || "").trim();
        const ventaId = String(ext.ventaId || "").trim() || null;

        const extCreatedAt = toDateSafe(ext.createdAt);
        if (!extCreatedAt) {
          summary.skipped += 1;
          summary.updates.push({ tipo: "rollback_skip_no_createdAt", orderId: orderId || null, ventaId, dryRun });
          continue;
        }

        const order = await findOrderByOrderId(db, orderId);
        const orderCreatedAt = toDateSafe(order?.createdAt);
        const keep = isWithinInclusive(orderCreatedAt, start, end);
        if (keep) {
          summary.skipped += 1;
          summary.updates.push({ tipo: "rollback_keep_in_window", orderId: orderId || null, ventaId, createdAt: order?.createdAt || null, dryRun });
          continue;
        }

        summary.rollbackPlanned += 1;
        summary.updates.push({
          tipo: "rollback_delete_outside_window",
          orderId: orderId || null,
          orderDocId: order?.id || null,
          orderCreatedAt: order?.createdAt || null,
          ventaId,
          windowStart: start.toISOString(),
          windowEnd: end.toISOString(),
          dryRun,
        });

        if (dryRun) continue;

        if (ventaId) {
          await deleteDoc(doc(db, "ventas", ventaId));
          summary.rollbackDeletedVentas += 1;
        }

        await deleteDoc(doc(db, "ventasExternal", orderId));
        summary.rollbackDeletedVentasExternal += 1;

        if (order?.id) {
          await setDoc(
            doc(db, "orders", String(order.id)),
            { ventaId: deleteField(), ventaNumeroPedido: deleteField(), updatedAt: nowIso },
            { merge: true }
          );
          summary.rollbackUpdatedOrders += 1;
        }
      }

      return withCors(NextResponse.json({ success: true, summary }, { status: 200 }));
    }

    if (includeOrdersBackfill) {
      const ordersSnap = await (async () => {
        try {
          return await getDocs(
            query(
              collection(db, "orders"),
              where("createdAt", ">=", sinceDate.toISOString()),
              fsLimit(Math.max(1, Math.min(500, limit)))
            )
          );
        } catch {
          try {
            return await getDocs(collection(db, "orders"));
          } catch {
            return null;
          }
        }
      })();

      if (ordersSnap && !ordersSnap.empty) {
        summary.scannedOrders = ordersSnap.size;
        for (const d of ordersSnap.docs) {
          const order = { id: d.id, ...d.data() };
          if (!shouldIncludeOrder({ order, sinceDate, onlyPending: onlyPendingOrders })) continue;

          const orderKey = resolveOrderKey(order);
          const loose = await findVentaByOrderLoose(db, order);
          const existingVenta = loose.venta;
          const linkedVentaId = String(order?.ventaId || "").trim() || null;
          const ventaSyncError = String(order?.ventaSyncError || "").trim() || null;

          if (ventaSyncError) summary.ordersWithVentaSyncError += 1;

          let ventaExternalLink = null;
          if (orderKey) {
            const extSnap = await getDoc(doc(db, "ventasExternal", orderKey));
            if (extSnap.exists()) {
              const ext = extSnap.data() || {};
              ventaExternalLink = {
                ventaId: ext.ventaId || null,
                numeroPedido: ext.numeroPedido || null,
              };
              summary.ordersWithVentaExternalLink += 1;
            }
          }

          const hasVenta = Boolean(existingVenta) || Boolean(linkedVentaId) || Boolean(ventaExternalLink?.ventaId);
          if (hasVenta) {
            const shouldWrite = !dryRun && !reportOnly;
            if (existingVenta && loose.match && loose.match !== "ventas.idExterno") {
              summary.updates.push({
                tipo: "venta_found_by_alt_field",
                orderId: orderKey || null,
                ventaId: existingVenta.id,
                numeroPedido: existingVenta.numeroPedido || null,
                match: loose.match,
                dryRun,
              });
            }
            if (!existingVenta && linkedVentaId) {
              summary.updates.push({
                tipo: "order_has_link_but_missing_external_match",
                orderId: orderKey || null,
                ventaId: linkedVentaId,
                ventaSyncError,
                dryRun,
              });
            }
            if (existingVenta && !linkedVentaId && !ventaExternalLink?.ventaId) {
              summary.updates.push({
                tipo: "venta_exists_but_order_missing_link",
                orderId: orderKey || null,
                ventaId: existingVenta.id,
                numeroPedido: existingVenta.numeroPedido || null,
                match: loose.match || "unknown",
                dryRun,
              });
            }

            if (orderKey && existingVenta && !ventaExternalLink?.ventaId) {
              summary.updates.push({
                tipo: "missing_ventasExternal_link",
                orderId: orderKey,
                ventaId: existingVenta.id,
                numeroPedido: existingVenta.numeroPedido || null,
                dryRun,
              });
              if (shouldWrite) {
                await setDoc(
                  doc(db, "ventasExternal", orderKey),
                  {
                    orderId: orderKey,
                    ventaId: existingVenta.id,
                    numeroPedido: existingVenta.numeroPedido || null,
                    reconciledAt: nowIso,
                    source: "reconcile",
                  },
                  { merge: true }
                );
              }
            }

            if (existingVenta && !linkedVentaId) {
              const orderDocIdToUpdate = String(order?.id || orderKey || "").trim();
              if (orderDocIdToUpdate) {
                summary.updates.push({
                  tipo: "repair_order_link",
                  orderId: orderKey || null,
                  orderDocId: orderDocIdToUpdate,
                  ventaId: existingVenta.id,
                  numeroPedido: existingVenta.numeroPedido || null,
                  dryRun,
                });
                if (shouldWrite) {
                  await setDoc(
                    doc(db, "orders", orderDocIdToUpdate),
                    { ventaId: existingVenta.id, ventaNumeroPedido: existingVenta.numeroPedido || null, updatedAt: nowIso, ventaSyncError: null },
                    { merge: true }
                  );
                }
              }
            }
            continue;
          }

          const razones = [];
          if (!orderKey) razones.push("orderId_missing");
          if (!hasItems(order)) razones.push("order_no_items");
          const customerEmail = String(order?.customerInfo?.email || order?.userId || "").trim();
          if (!customerEmail) razones.push("order_missing_customer_email");
          if (ventaSyncError) razones.push(`order_ventaSyncError:${ventaSyncError}`);
          if (orderKey && !ventaExternalLink?.ventaId && !linkedVentaId) razones.push("order_missing_link_fields");
          const createdBy = order?.createdBy;
          if (!createdBy) razones.push("order_createdBy_missing");
          else if (String(createdBy).trim() !== "internal_api") razones.push(`order_createdBy:${String(createdBy).trim()}`);
          else razones.push("order_createdBy_internal_api");
          if (orderKey && order?.id && String(order.id).trim() !== String(orderKey).trim()) razones.push("order_docId_not_orderId");

          summary.missingVentasFromOrders += 1;
          summary.updates.push({
            tipo: "missing_venta_from_order",
            orderDocId: order?.id || null,
            orderId: orderKey || null,
            createdAt: order?.createdAt || null,
            status: order?.status || null,
            paymentStatus: order?.paymentStatus || null,
            derivedEstado: deriveEstadoFromOrder(order),
            hasItems: hasItems(order),
            ventaSyncError,
            razones: razones.length ? razones : ["unknown"],
            dryRun,
          });

          if (reportOnly) continue;

          const res = await createVentaFromOrder({ db, order, dryRun, dryRunNumberGen, nowIso });
          if (res.ok && (res.status === "created" || res.status === "dry_run_created")) {
            summary.createdVentasFromOrders += 1;
            summary.updates.push({ tipo: "create_venta_from_order", orderId: orderKey || null, ...res });
          } else if (!res.ok) {
            summary.errors += 1;
            summary.updates.push({ tipo: "create_venta_from_order_failed", orderId: orderKey || null, error: res.error || "unknown", dryRun });
          }
        }
      }
    }

    const ventasSnap = await (async () => {
      try {
        return await getDocs(
          query(
            collection(db, "ventas"),
            orderBy("fechaCreacion", "desc"),
            fsLimit(Math.max(1, Math.min(1000, limit)))
          )
        );
      } catch {
        return await getDocs(collection(db, "ventas"));
      }
    })();

    for (const d of ventasSnap.docs) {
      const venta = { id: d.id, ...d.data() };
      const createdAt = toDateSafe(venta?.fechaCreacion || venta?.creadoEn || venta?.fecha);
      if (createdAt && createdAt < sinceDate) continue;

      const estadoPago = normalizeEstadoPago(venta?.estadoPago);
      const totalVenta = parseNumberLoose(venta?.total);
      const pagosArray = Array.isArray(venta?.pagos) ? venta.pagos : [];
      const montoAbonado =
        pagosArray.length > 0
          ? pagosArray.reduce((acc, p) => acc + parseNumberLoose(p?.monto), 0)
          : parseNumberLoose(venta?.montoAbonado);
      const inconsistentePagado = estadoPago === "pagado" && montoAbonado <= 0 && totalVenta > 0;
      const esPendienteOParcial = estadoPago === "pendiente" || estadoPago === "parcial";

      if (!esPendienteOParcial && !inconsistentePagado) continue;
      summary.scannedVentas += 1;

      const orderId = resolveOrderIdFromVenta(venta);
      const order = await findOrderByOrderId(db, orderId);
      const paymentId = resolvePaymentIdFromVentaOrOrder({ venta, order });

      let estadoDestino = estadoPago;
      let pagoMonto = 0;
      let mpStatus = null;
      let fuente = null;

      if (paymentId) {
        const mp = await fetchMercadoPagoPayment(paymentId);
        if (mp.ok) {
          fuente = "mercadopago";
          const derived = derivePagoFromMp({ mpPayment: mp.data, ventaTotal: totalVenta });
          estadoDestino = derived.estadoPago;
          pagoMonto = derived.monto;
          mpStatus = derived.mpStatus;
        } else {
          fuente = "order";
          estadoDestino = deriveEstadoFromOrder(order);
        }
      } else if (order) {
        fuente = "order";
        estadoDestino = deriveEstadoFromOrder(order);
      } else {
        summary.skipped += 1;
        summary.updates.push({ tipo: "skip", ventaId: venta.id, numeroPedido: venta.numeroPedido || "", motivo: "sin_order_y_sin_paymentId" });
        continue;
      }

      const needsEstadoUpdate = normalizeEstadoPago(estadoDestino) !== estadoPago;
      const shouldAddPago = (estadoDestino === "pagado" || estadoDestino === "parcial") && pagoMonto > 0;
      const alreadyHasPayment = paymentId && pagosArray.some((p) => String(p?.paymentId || "").trim() === String(paymentId));

      if (!needsEstadoUpdate && (!shouldAddPago || alreadyHasPayment)) {
        summary.skipped += 1;
        continue;
      }

      const nextPagos = (() => {
        if (!shouldAddPago || alreadyHasPayment) return pagosArray;
        const entry = buildPagoEntry({
          metodo: venta?.formaPago || "mercado_pago",
          monto: pagoMonto,
          fecha: nowIso,
          referencia: paymentId ? `mp:${paymentId}` : fuente,
          paymentId,
          status: mpStatus || order?.paymentStatus || order?.status || null,
        });
        return [...pagosArray, entry];
      })();

      const updates = {
        actualizadoEn: nowIso,
        reconciliacion: {
          corridoEn: nowIso,
          fuente: fuente || null,
          orderId: orderId || null,
          paymentId: paymentId || null,
          mpStatus: mpStatus || null,
        },
      };
      if (needsEstadoUpdate) updates.estadoPago = estadoDestino;
      if (shouldAddPago && !alreadyHasPayment) updates.pagos = nextPagos;

      summary.updates.push({
        tipo: "update_venta",
        ventaId: venta.id,
        numeroPedido: venta.numeroPedido || "",
        estadoAntes: estadoPago,
        estadoDespues: needsEstadoUpdate ? estadoDestino : estadoPago,
        montoPagoAgregado: shouldAddPago && !alreadyHasPayment ? pagoMonto : 0,
        fuente,
        orderId,
        paymentId,
        dryRun,
      });

      if (!dryRun) {
        await setDoc(doc(db, "ventas", venta.id), updates, { merge: true });
      }
      summary.updatedVentas += 1;
    }

    return withCors(NextResponse.json({ success: true, summary }, { status: 200 }));
  } catch (err) {
    const status = err?.status || 500;
    return withCors(NextResponse.json({ success: false, error: err?.message || "internal_error" }, { status }));
  }
}
