"use client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Icon } from "@iconify/react";
import { FileText } from "lucide-react";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import { columnsFacturasEmitidas } from "./components/columns-facturas-emitidas";
import { useFacturas } from "./hooks/useFacturas";

const DataTableEnhanced = dynamic(
  () => import("@/components/ui/data-table-enhanced").then((m) => ({ default: m.DataTableEnhanced })),
  {
    ssr: false,
    loading: () => (
      <div className="h-64 rounded-xl bg-default-100/50 animate-pulse" aria-hidden />
    ),
  }
);

const FacturacionPage = () => {
  const router = useRouter();
  const params = useParams();
  const { lang } = params;

  const { facturas, loading, refetch } = useFacturas();

  return (
    <div className="flex flex-col gap-8 py-8 mx-auto font-sans">
      <div className="grid grid-cols-1 gap-8 px-2">
        <Card className="rounded-2xl shadow-2xl border-0 bg-gradient-to-br from-white to-green-50/30 overflow-hidden">
          <CardHeader className="pb-4 border-b border-gray-100 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-t-2xl">
            <CardTitle className="text-2xl font-bold text-gray-900 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl flex items-center justify-center shadow-lg">
                  <FileText className="w-7 h-7 text-white" />
                </div>
                <div>
                  <div className="text-2xl font-bold text-gray-900">Facturación</div>
                  <div className="text-sm font-medium text-gray-600">
                    {loading
                      ? "Cargando..."
                      : `${facturas.length} comprobante${facturas.length !== 1 ? "s" : ""} emitido${facturas.length !== 1 ? "s" : ""} con CAE`}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={refetch}
                  className="flex items-center gap-2 px-3 py-2 text-sm text-gray-500 border border-gray-200 rounded-lg hover:bg-gray-50 transition-all"
                >
                  <Icon icon="heroicons:arrow-path" className="w-4 h-4" />
                  Actualizar
                </button>
                <button
                  onClick={() => router.push(`/${lang}/facturacion/create`)}
                  className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-lg font-medium hover:from-blue-700 hover:to-indigo-700 transition-all shadow-md text-sm cursor-pointer"
                >
                  <Icon icon="heroicons:plus" className="w-5 h-5" />
                  Nueva Factura Manual
                </button>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 p-0">
            <div className="overflow-hidden rounded-b-2xl">
              {loading ? (
                <div className="h-40 flex items-center justify-center text-gray-400 text-sm gap-2">
                  <Icon icon="lucide:loader-2" className="w-5 h-5 animate-spin" />
                  Cargando facturas...
                </div>
              ) : (
                <DataTableEnhanced
                  data={facturas}
                  columns={columnsFacturasEmitidas}
                  searchPlaceholder="Buscar por cliente, CAE o N° comprobante..."
                  className="border-0"
                  defaultSorting={[{ id: "fechaEmision", desc: true }]}
                  compact={true}
                />
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default FacturacionPage;
