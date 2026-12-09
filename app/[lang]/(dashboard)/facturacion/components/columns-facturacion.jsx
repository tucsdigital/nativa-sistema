"use client";
/* =========================================================================================
   COMPONENTE: COLUMNAS DE LA TABLA DE FACTURACIÓN
   Configuración visual de la grilla de datos y del botón "Automático" de AFIP.
========================================================================================= */
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Icon } from "@iconify/react";
import Link from "next/link";
import { Trash2, Calendar, User, DollarSign, FileText, ShoppingCart, Clock, CheckCircle, AlertCircle, XCircle } from "lucide-react";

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

const formatCurrency = (amount) => {
  if (!amount || isNaN(amount)) return "0";
  return new Intl.NumberFormat("es-AR", {
    style: "decimal",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
};

export const columnsFacturacion = (lang, onFacturarAutomatico) => [
  {
    accessorKey: "numeroPedido",
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <ShoppingCart className="w-4 h-4 text-emerald-600" />
        <span className="font-semibold">N° Pedido (Ref)</span>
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
          <span className="text-xs text-gray-500 whitespace-nowrap">
            {row?.original?.cliente?.cuit || row?.original?.cliente?.email || "-"}
          </span>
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
        <span className="font-semibold">Fecha Venta</span>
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
        <span className="font-semibold">Total Neto</span>
      </div>
    ),
    cell: ({ row }) => (
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 bg-gradient-to-br from-emerald-100 to-emerald-200 rounded-lg flex items-center justify-center">
          <DollarSign className="w-4 h-4 text-emerald-600" />
        </div>
        <span className="font-bold text-sm text-gray-900">
          ${formatCurrency(row.getValue("total") || 0)}
        </span>
      </div>
    ),
    enableSorting: true,
  },
  {
    accessorKey: "estadoFacturacion",
    header: ({ column }) => (
      <div className="flex items-center gap-2">
        <FileText className="w-4 h-4 text-purple-600" />
        <span className="font-semibold">Facturado</span>
      </div>
    ),
    cell: ({ row }) => {
      const status = row.original.estadoFacturacion || "pendiente";
      
      return (
        <div className="flex items-center gap-2">
          <Badge
            className={`rounded-full px-3 py-1 text-xs font-medium border ${status === 'facturado' ? 'bg-green-100 text-green-800 border-green-200' : 'bg-yellow-100 text-yellow-800 border-yellow-200'}`}
          >
            {status === 'facturado' ? 'FACTURADO' : 'PENDIENTE'}
          </Badge>
        </div>
      );
    },
    enableSorting: true,
  },
  {
    id: "actions",
    header: "Acciones",
    cell: ({ row }) => {
      const isFacturado = row.original.estadoFacturacion === "facturado";
      return (
        <div className="flex items-center gap-2">
          <Link href={`/${lang}/facturacion/create/${row.original.id}`}>
             <Button
                size="sm"
                variant="default"
                disabled={isFacturado}
                className="h-9 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 transition-all font-semibold shadow-sm disabled:opacity-50"
                title="Manual"
             >
                <Icon icon="heroicons:document-plus" className="w-4 h-4 mr-2" />
                Manual
             </Button>
          </Link>
          <Button
            size="sm"
            variant="outline"
            disabled={isFacturado || (row.original._isProcessingAuto)}
            className="h-9 px-4 border-emerald-500 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 transition-all font-semibold shadow-sm disabled:opacity-50"
            title="Automático"
            onClick={(e) => {
              e.stopPropagation();
              if (onFacturarAutomatico) {
                 onFacturarAutomatico(row.original);
              }
            }}
          >
            {row.original._isProcessingAuto ? (
               <Icon icon="lucide:loader-2" className="w-4 h-4 mr-2 text-emerald-500 animate-spin" />
            ) : (
               <Icon icon="heroicons:bolt" className="w-4 h-4 mr-2 text-emerald-500" />
            )}
            Automático
          </Button>
        </div>
      );
    },
    enableSorting: false,
  },
];
