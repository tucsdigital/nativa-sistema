"use client";
import { Badge } from "@/components/ui/badge";
import { Calendar, User, DollarSign, FileText, Hash, ShieldCheck, Download, Loader2, Eye } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { usePathname } from "next/navigation";

const BotonDescargarFactura = ({ id, facturaData }) => {
  const [loading, setLoading] = useState(false);

  const handleDescargar = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch("/api/pdf/factura-html", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, facturaData }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        alert(`Error al generar factura: ${errText}`);
        setLoading(false);
        return;
      }
      
      const html = await res.text();
      const tipoRaw = String(facturaData?.tipoComprobante || "Factura");
      const tipoNorm = tipoRaw.toLowerCase();
      const tipoCorto = tipoNorm.includes("nota de crédito")
        ? "NC"
        : tipoNorm.includes("nota de débito")
          ? "ND"
          : "F";
      const letra = tipoNorm.includes(" a")
        ? "A"
        : tipoNorm.includes(" c")
          ? "C"
          : "B";
      const ptoVta = String(facturaData?.puntoVenta ?? "").padStart(4, "0");
      const numero = String(facturaData?.numeroComprobante ?? "").padStart(8, "0");
      const fileBaseName = `Factura_${tipoCorto}${letra}_${ptoVta}-${numero}`.replace(/[^\w.-]/g, "_");
      const htmlWithTitle = html.includes("<title>")
        ? html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${fileBaseName}</title>`)
        : html.replace(/<head([^>]*)>/i, `<head$1><title>${fileBaseName}</title>`);
      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "none";
      document.body.appendChild(iframe);
      
      let printed = false;
      const previousTitle = document.title;
      const printOnce = () => {
        if (printed) return;
        printed = true;
        try {
          if (iframe.contentDocument) {
            iframe.contentDocument.title = fileBaseName;
          }
          document.title = fileBaseName;
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch (e) {
          console.error("Error al imprimir:", e);
        }
        setLoading(false);
        setTimeout(() => {
          document.title = previousTitle;
          if (iframe.parentNode) document.body.removeChild(iframe);
        }, 2000);
      };
      
      iframe.contentDocument?.open();
      iframe.contentDocument?.write(htmlWithTitle);
      iframe.contentDocument?.close();
      
      setTimeout(() => {
        printOnce();
      }, 500);
      
    } catch (e) {
      console.error(e);
      alert("Error al intentar descargar.");
      setLoading(false);
    }
  };

  return (
    <Button
      variant="outline"
      size="sm"
      className="h-7 px-2 text-xs border-indigo-200 text-indigo-700 hover:bg-indigo-50"
      onClick={handleDescargar}
      disabled={loading}
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5 mr-1" />}
      {loading ? "" : "PDF"}
    </Button>
  );
};

const BotonVerFactura = ({ id }) => {
  const pathname = usePathname();
  const lang = pathname?.split("/").filter(Boolean)?.[0] || "es";
  return (
    <Button
      asChild
      variant="outline"
      size="sm"
      className="h-7 px-2 text-xs border-blue-200 text-blue-700 hover:bg-blue-50"
    >
      <Link href={`/${lang}/facturacion/${id}`}>
        <Eye className="w-3.5 h-3.5 mr-1" />
        Ver
      </Link>
    </Button>
  );
};

const formatDate = (dateString) => {
  if (!dateString) return "-";
  const raw = String(dateString).trim();
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  try {
    return new Date(raw).toLocaleDateString("es-AR", {
      day: "2-digit", month: "2-digit", year: "numeric",
    });
  } catch {
    return raw;
  }
};

const formatCurrency = (amount) => {
  if (!amount && amount !== 0) return "-";
  return new Intl.NumberFormat("es-AR", {
    style: "decimal",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
};

export const columnsFacturasEmitidas = [
  {
    accessorKey: "numeroComprobante",
    header: () => (
      <div className="flex items-center gap-2">
        <Hash className="w-4 h-4 text-indigo-600" />
        <span className="font-semibold">Comprobante</span>
      </div>
    ),
    cell: ({ row }) => (
      <div className="flex flex-col">
        <span className="font-mono text-sm font-bold text-gray-900">
          {row.original.tipoComprobante?.replace("Factura ", "F") ?? "F"}{" "}
          {row.original.puntoVenta}-{row.getValue("numeroComprobante") ?? "-"}
        </span>
        <span className="text-xs text-gray-500">
          PtoVta {row.original.puntoVenta}
        </span>
      </div>
    ),
    enableSorting: true,
  },
  {
    accessorKey: "cliente",
    header: () => (
      <div className="flex items-center gap-2">
        <User className="w-4 h-4 text-indigo-600" />
        <span className="font-semibold">Cliente</span>
      </div>
    ),
    cell: ({ row }) => {
      const cliente = row.original.cliente;
      return (
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-gradient-to-br from-indigo-100 to-indigo-200 rounded-full flex items-center justify-center shrink-0">
            <span className="text-sm font-bold text-indigo-700">
              {(cliente?.razonSocial || "?")[0].toUpperCase()}
            </span>
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-sm font-semibold text-gray-900 truncate">
              {(cliente?.razonSocial || "-").toUpperCase()}
            </span>
            <span className="text-xs text-gray-400">
              {cliente?.tipoDocumento}: {cliente?.numeroDocumento || "-"}
            </span>
          </div>
        </div>
      );
    },
    enableSorting: false,
  },
  {
    accessorKey: "fechaEmision",
    header: () => (
      <div className="flex items-center gap-2">
        <Calendar className="w-4 h-4 text-green-600" />
        <span className="font-semibold">Fecha Emisión</span>
      </div>
    ),
    cell: ({ row }) => (
      <span className="text-sm text-gray-700">
        {formatDate(row.getValue("fechaEmision"))}
      </span>
    ),
    enableSorting: true,
  },
  {
    accessorKey: "montos",
    header: () => (
      <div className="flex items-center gap-2">
        <DollarSign className="w-4 h-4 text-emerald-600" />
        <span className="font-semibold">Total</span>
      </div>
    ),
    cell: ({ row }) => {
      const montos = row.original.montos;
      return (
        <div className="flex flex-col">
          <span className="font-bold text-sm text-gray-900">
            ${formatCurrency(montos?.total ?? 0)}
          </span>
          <span className="text-xs text-gray-400">
            Neto: ${formatCurrency(montos?.neto ?? 0)}
          </span>
        </div>
      );
    },
    enableSorting: false,
  },
  {
    accessorKey: "cae",
    header: () => (
      <div className="flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-green-600" />
        <span className="font-semibold">CAE</span>
      </div>
    ),
    cell: ({ row }) => {
      const cae = row.getValue("cae");
      const vto = row.original.vencimientoCae;
      return cae ? (
        <div className="flex flex-col">
          <span className="font-mono text-xs font-bold text-green-700 tracking-wide">
            {cae}
          </span>
          {vto && (
            <span className="text-xs text-gray-400">
              Vto: {vto.slice(0, 4)}-{vto.slice(4, 6)}-{vto.slice(6, 8)}
            </span>
          )}
        </div>
      ) : (
        <span className="text-xs text-gray-400">-</span>
      );
    },
    enableSorting: false,
  },
  {
    accessorKey: "estadoAFIP",
    header: () => (
      <div className="flex items-center gap-2">
        <FileText className="w-4 h-4 text-purple-600" />
        <span className="font-semibold">Estado</span>
      </div>
    ),
    cell: ({ row }) => {
      const estado = row.getValue("estadoAFIP") ?? "Pendiente";
      const isAprobado = estado === "Aprobado";
      const id = row.original.id; // Asumimos que la row tiene el ID del doc
      
      return (
        <div className="flex items-center gap-2">
          <Badge
            className={`rounded-full px-3 py-1 text-xs font-semibold border ${
              isAprobado
                ? "bg-green-100 text-green-800 border-green-200"
                : "bg-yellow-100 text-yellow-800 border-yellow-200"
            }`}
          >
            {isAprobado ? "✓ APROBADO" : estado.toUpperCase()}
          </Badge>
          <BotonVerFactura id={id} />
          {isAprobado && <BotonDescargarFactura id={id} facturaData={row.original} />}
        </div>
      );
    },
    enableSorting: true,
  },
];
