"use client";

import { Plus, Undo2 } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export default function PromotionLifecycle({ isDraft, onCreate, onDiscard, disabled = false }) {
  const actionRef = useRef(null);
  return (
      <AlertDialog>
        {isDraft ? (
          <Button ref={actionRef} type="button" variant="ghost" disabled={disabled} className="min-h-11" onClick={() => { onDiscard(); requestAnimationFrame(() => actionRef.current?.focus()); }}>
            <Undo2 size={15} className="mr-2 shrink-0" />Volver a la promoción anterior
          </Button>
        ) : (
        <AlertDialogTrigger asChild>
          <Button ref={actionRef} type="button" variant="ghost" disabled={disabled} className="min-h-11">
            <Plus size={16} className="mr-2" />Crear otra promoción
          </Button>
        </AlertDialogTrigger>
        )}
        <AlertDialogContent className="w-[calc(100%-32px)] rounded-2xl p-5 sm:p-6" onCloseAutoFocus={(event) => { event.preventDefault(); actionRef.current?.focus(); }}>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Crear otra promoción?</AlertDialogTitle>
            <AlertDialogDescription className="leading-relaxed">
              Vas a preparar otra promoción. La actual seguirá igual hasta que guardes la nueva.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <p className="text-sm leading-relaxed text-default-600">Conservaremos tus textos, productos y preferencias como punto de partida. Podés revisarlos y elegir nuevas fechas antes de guardar.</p>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel type="button" color="secondary" variant="outline" className="min-h-11 px-4 py-2">Cancelar</AlertDialogCancel>
            <AlertDialogAction type="button" color="primary" disabled={disabled} className="min-h-11 px-4 py-2" onClick={onCreate}>Crear promoción</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
  );
}

export function PromotionDraftNotice() {
  return <div className="rounded-xl border border-primary/20 bg-primary/5 p-4" role="status">
    <p className="text-sm font-semibold">Estás preparando otra promoción</p>
    <p className="mt-1 text-xs leading-relaxed text-default-600">Elegí las fechas y revisá la configuración. La promoción anterior seguirá igual hasta que guardes los cambios. Si la nueva no está activada, al guardar quedará desactivada.</p>
  </div>;
}
