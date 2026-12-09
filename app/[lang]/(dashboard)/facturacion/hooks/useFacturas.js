"use client";
import { db } from "@/lib/firebase";
import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { useEffect, useState } from "react";

/**
 * Hook para obtener las facturas emitidas desde Firestore.
 */
export function useFacturas() {
  const [facturas, setFacturas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchFacturas = async () => {
    try {
      setLoading(true);
      setError(null);
      const q = query(collection(db, "facturas"), orderBy("fechaCreacion", "desc"));
      const snap = await getDocs(q);
      const data = snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: d.id,
          ...raw,
          fechaCreacion: raw.fechaCreacion?.toDate?.()?.toISOString() ?? raw.fechaCreacion ?? null,
        };
      });
      setFacturas(data);
    } catch (err) {
      setError(err.message ?? "Error al cargar facturas");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFacturas();
  }, []);

  return { facturas, loading, error, refetch: fetchFacturas };
}
