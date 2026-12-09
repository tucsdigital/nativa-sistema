"use client";

import { useId, useState } from "react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { CalendarDays, ChevronDown, Clock3 } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { argentinaDateParts, argentinaDateToISO, calendarDateFromDay, dayFromCalendarDate } from "@/lib/argentina-date";

export default function CampaignDatePicker({ label, value, onChange, defaultTime = "00:00", min, required = false }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const { date, time } = argentinaDateParts(value);
  const selected = calendarDateFromDay(date);
  const minParts = argentinaDateParts(min);
  const minDay = calendarDateFromDay(minParts.date);
  const invalid = Boolean(value && min && Date.parse(value) <= Date.parse(min));
  const today = argentinaDateParts(new Date().toISOString()).date;

  const selectDay = (day) => {
    if (!day) return;
    onChange(argentinaDateToISO(dayFromCalendarDate(day), time || defaultTime));
    setOpen(false);
  };

  return (
    <div className="min-w-0 space-y-2" data-campaign-date-picker={label}>
      <label id={`${id}-label`} htmlFor={`${id}-date`} className="text-sm font-medium">{label}{required && <span aria-hidden="true"> *</span>}</label>
      <div className="rounded-xl border border-default-200 bg-background p-3">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              id={`${id}-date`}
              type="button"
              aria-label={`${label}: ${selected ? format(selected, "dd/MM/yyyy") : "seleccionar fecha"}${required ? ", obligatorio" : ""}`}
              aria-describedby={`${id}-hint`}
              className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-sm transition-colors hover:bg-default-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <CalendarDays size={18} className="shrink-0 text-primary" />
              <span className={`flex-1 ${selected ? "font-medium" : "text-default-500"}`}>{selected ? format(selected, "dd/MM/yyyy") : "Seleccionar fecha"}</span>
              <ChevronDown size={15} className="shrink-0 text-default-400" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" collisionPadding={12} className="w-[296px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-2xl p-0" style={{ maxHeight: "var(--radix-popover-content-available-height)" }} aria-label={`Calendario: ${label}`}>
            <div className="border-b border-default-200 px-4 py-3"><p className="text-sm font-semibold">{label}</p><p className="mt-1 text-xs text-default-500">Elegí un día · Horario de Argentina</p></div>
            <Calendar
              mode="single"
              locale={es}
              weekStartsOn={1}
              initialFocus
              required
              selected={selected}
              defaultMonth={selected || minDay || calendarDateFromDay(today)}
              onSelect={selectDay}
              disabled={minDay ? { before: minDay } : undefined}
              className="p-3"
              labels={{ labelNext: () => "Mes siguiente", labelPrevious: () => "Mes anterior" }}
            />
            <div className="flex items-center justify-between gap-3 border-t border-default-200 px-4 py-3">
              <button type="button" className="rounded px-2 py-1 text-xs font-semibold text-primary focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40" disabled={Boolean(minParts.date && today < minParts.date)} onClick={() => selectDay(calendarDateFromDay(today))}>Hoy</button>
              <button type="button" className="rounded px-2 py-1 text-xs text-default-500 focus-visible:ring-2 focus-visible:ring-primary" disabled={!value} onClick={() => { onChange(""); setOpen(false); }}>Limpiar</button>
            </div>
          </PopoverContent>
        </Popover>
        <div className="mt-2 flex items-center gap-3 border-t border-default-200 px-2 pt-3">
          <Clock3 size={16} className="shrink-0 text-default-500" />
          <label htmlFor={`${id}-time`} className="flex-1 text-xs text-default-500">Hora de Argentina</label>
          <input
            id={`${id}-time`}
            type="time"
            lang="es-AR"
            aria-label={`Hora: ${label}`}
            aria-invalid={invalid}
            aria-describedby={`${id}-hint`}
            value={time || defaultTime}
            required={required}
            disabled={!selected}
            step={60}
            className="min-h-10 min-w-0 max-w-[120px] rounded-lg border border-default-200 bg-background px-2 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
            onChange={(event) => { if (date && event.target.value) onChange(argentinaDateToISO(date, event.target.value)); }}
          />
        </div>
      </div>
      <p id={`${id}-hint`} className={`text-xs leading-relaxed ${invalid ? "text-red-600" : "text-default-500"}`} role={invalid ? "alert" : undefined}>
        {invalid ? "El cierre debe ser posterior al inicio, incluyendo la hora." : "Fecha dd/mm/aaaa · Hora 24 h · UTC−03:00"}
      </p>
    </div>
  );
}
