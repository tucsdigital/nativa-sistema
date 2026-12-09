import { NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit as fsLimit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  where,
  writeBatch,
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
      query(collection(db, "ventas"), orderBy("numeroPedido", "desc"), fsLimit(200))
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

async function collectRefsToUpdate({ ventaId, oldNumeroPedido, newNumeroPedido }) {
  const updates = [];

  // envios por ventaId
  try {
    const snap = await getDocs(query(collection(db, "envios"), where("ventaId", "==", ventaId), fsLimit(50)));
    for (const d of snap.docs) {
      updates.push({ ref: doc(db, "envios", d.id), data: { numeroPedido: newNumeroPedido } });
    }
  } catch {
    // ignore (índices/permiso)
  }

  // ventasExternal por ventaId
  try {
    const snap = await getDocs(query(collection(db, "ventasExternal"), where("ventaId", "==", ventaId), fsLimit(10)));
    for (const d of snap.docs) {
      updates.push({ ref: doc(db, "ventasExternal", d.id), data: { numeroPedido: newNumeroPedido } });
    }
  } catch {}

  // orders por ventaId
  try {
    const snap = await getDocs(query(collection(db, "orders"), where("ventaId", "==", ventaId), fsLimit(10)));
    for (const d of snap.docs) {
      updates.push({ ref: doc(db, "orders", d.id), data: { ventaNumeroPedido: newNumeroPedido } });
    }
  } catch {}

  // movimientos por referenciaId
  try {
    const snap = await getDocs(query(collection(db, "movimientos"), where("referenciaId", "==", ventaId), fsLimit(500)));
    for (const d of snap.docs) {
      const data = d.data() || {};
      if (data.numeroPedido === oldNumeroPedido) {
        updates.push({ ref: doc(db, "movimientos", d.id), data: { numeroPedido: newNumeroPedido } });
      }
    }
  } catch {}

  return updates;
}

async function commitBatches({ updates = [], dryRun }) {
  if (dryRun) return { committed: 0 };
  let committed = 0;
  for (let i = 0; i < updates.length; i += 400) {
    const chunk = updates.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const u of chunk) {
      batch.set(u.ref, u.data, { merge: true });
    }
    await batch.commit();
    committed += chunk.length;
  }
  return { committed };
}

export async function POST(request) {
  const headers = request.headers || new Headers();
  try {
    if (!isAuthorizedApiKey(headers)) {
      return withCors(NextResponse.json({ success: false, error: "unauthorized" }, { status: 401 }));
    }

    const body = await request.json().catch(() => ({}));
    const now = new Date();
    const monthStartIso = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0)).toISOString();
    const windowStart = toDateSafe(body?.windowStart || monthStartIso) || new Date(monthStartIso);
    const windowEnd = toDateSafe(body?.windowEnd || new Date().toISOString()) || new Date();
    const dryRun = body?.dryRun !== undefined ? Boolean(body.dryRun) : true;
    const maxScan = Math.max(1, Math.min(20000, Number(body?.maxScan || 20000)));

    const nowIso = new Date().toISOString();
    const counterLast = await ensureVentasCounterUpToDate(nowIso);

    const ventasSnap = await getDocs(collection(db, "ventas"));
    const ventasDocs = ventasSnap.docs.slice(0, maxScan).map((d) => ({ id: d.id, ...d.data() }));

    const summary = {
      dryRun,
      windowStart: windowStart.toISOString(),
      windowEnd: windowEnd.toISOString(),
      scannedVentas: ventasDocs.length,
      counterLast,
      maxNumeroEncontrado: 0,
      duplicatesGroups: 0,
      duplicatesVentas: 0,
      outOfOrderVentas: 0,
      plannedRenumbers: 0,
      updatedDocs: 0,
      newCounterLast: counterLast,
      sample: [],
    };

    const byNumero = new Map();
    let maxNumero = 0;
    const ventasNormalized = [];
    for (const v of ventasDocs) {
      const num = parseVentaNumero(v.numeroPedido);
      if (num && num > maxNumero) maxNumero = num;
      const createdAt = toDateSafe(v.fechaCreacion || v.creadoEn || v.fecha) || null;
      ventasNormalized.push({ id: v.id, numeroPedido: v.numeroPedido || null, num, createdAt });
      if (!num) continue;
      const list = byNumero.get(num) || [];
      list.push({ id: v.id, createdAt });
      byNumero.set(num, list);
    }
    summary.maxNumeroEncontrado = maxNumero;

    const duplicateLosers = new Set();
    for (const [num, list] of byNumero.entries()) {
      if (list.length <= 1) continue;
      summary.duplicatesGroups += 1;
      summary.duplicatesVentas += list.length;
      const sorted = [...list].sort((a, b) => {
        const ta = a.createdAt?.getTime() ?? 0;
        const tb = b.createdAt?.getTime() ?? 0;
        if (ta !== tb) return ta - tb;
        return String(a.id).localeCompare(String(b.id));
      });
      const keep = sorted[0];
      for (const entry of sorted.slice(1)) {
        const inWindow = isWithinInclusive(entry.createdAt, windowStart, windowEnd);
        if (inWindow) duplicateLosers.add(entry.id);
      }
      if (summary.sample.length < 10) {
        summary.sample.push({
          tipo: "duplicate_group",
          numero: `VENTA-${String(num).padStart(5, "0")}`,
          keepVentaId: keep.id,
          keepCreatedAt: keep.createdAt ? keep.createdAt.toISOString() : null,
          candidatesInWindow: sorted.slice(1).filter((e) => isWithinInclusive(e.createdAt, windowStart, windowEnd)).map((e) => e.id),
        });
      }
    }

    const outOfOrder = new Set();
    const ordered = ventasNormalized
      .filter((v) => v.createdAt instanceof Date && !isNaN(v.createdAt.getTime()) && Number.isFinite(v.num))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    let lastSeen = 0;
    for (const v of ordered) {
      if (v.num < lastSeen) {
        if (isWithinInclusive(v.createdAt, windowStart, windowEnd)) outOfOrder.add(v.id);
      } else {
        lastSeen = v.num;
      }
    }
    summary.outOfOrderVentas = outOfOrder.size;

    const toFix = new Set([...duplicateLosers, ...outOfOrder]);
    const toFixList = ventasNormalized
      .filter((v) => toFix.has(v.id))
      .sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0));

    summary.plannedRenumbers = toFixList.length;

    let next = Math.max(counterLast, maxNumero) + 1;
    const renumberPlan = toFixList.map((v) => {
      const newNumeroPedido = `VENTA-${String(next).padStart(5, "0")}`;
      next += 1;
      return { ventaId: v.id, oldNumeroPedido: v.numeroPedido, newNumeroPedido, createdAt: v.createdAt ? v.createdAt.toISOString() : null };
    });

    summary.newCounterLast = next - 1;

    const allUpdates = [];
    for (const item of renumberPlan) {
      allUpdates.push({ ref: doc(db, "ventas", item.ventaId), data: { numeroPedido: item.newNumeroPedido, actualizadoEn: nowIso } });
      const related = await collectRefsToUpdate(item);
      for (const r of related) allUpdates.push(r);
    }

    const { committed } = await commitBatches({ updates: allUpdates, dryRun });
    summary.updatedDocs = committed;

    if (!dryRun && renumberPlan.length) {
      const counterRef = doc(db, "counters", "ventasNumero");
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(counterRef);
        const last = snap.exists() ? Number(snap.data()?.last || 0) : 0;
        if (summary.newCounterLast > last) {
          tx.set(counterRef, { last: summary.newCounterLast, updatedAt: nowIso }, { merge: true });
        }
      });
    }

    const preview = renumberPlan.slice(0, 25).map((x) => ({
      ventaId: x.ventaId,
      old: x.oldNumeroPedido,
      new: x.newNumeroPedido,
      createdAt: x.createdAt,
    }));

    return withCors(
      NextResponse.json(
        {
          success: true,
          summary,
          preview,
        },
        { status: 200 }
      )
    );
  } catch (err) {
    return withCors(
      NextResponse.json(
        { success: false, error: "internal_error", details: err?.message },
        { status: 500 }
      )
    );
  }
}

