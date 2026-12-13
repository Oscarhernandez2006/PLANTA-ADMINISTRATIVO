import { useEffect, useMemo, useState } from 'react';
import { History, LoaderCircle, Save, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useEdicionesConsolidado, useEditarConsolidado, type EditarConsolidado, type FilaConsolidado } from './api';

/* Corrección de un lote del histórico de beneficio desde el Informe consolidado histórico:
 * formulario con todos los campos del lote, motivo opcional y, debajo, el historial de cambios
 * (quién, cuándo, campo, antes → después). Solo viajan al servidor los campos que cambian. */

const NOMBRE_CAMPO: Record<string, string> = {
  fecha: 'Fecha',
  proveedor: 'Proveedor',
  firmador: 'Firmador',
  cliente: 'Cliente',
  procedencia: 'Procedencia',
  municipio: 'Municipio',
  guia: 'Guía ICA',
  lote: 'Lote',
  novillo: 'Novillo',
  novilla: 'Novilla',
  vaca: 'Vaca',
  toro: 'Toro',
  bufalo: 'Búfalo(a)',
  pielKg: 'Piel (kg)',
  pepKg: 'PEP (kg)',
  pecKg: 'PEC (kg)',
};

type Form = Record<keyof typeof NOMBRE_CAMPO | 'motivo', string>;

const aForm = (f: FilaConsolidado): Form => ({
  fecha: f.fecha,
  proveedor: f.proveedor ?? '',
  firmador: f.firmador ?? '',
  cliente: f.cliente ?? '',
  procedencia: f.procedencia ?? '',
  municipio: f.municipio ?? '',
  guia: f.guia ?? '',
  lote: f.lote == null ? '' : String(f.lote),
  novillo: String(f.novillo),
  novilla: String(f.novilla),
  vaca: String(f.vaca),
  toro: String(f.toro),
  bufalo: String(f.bufalo),
  pielKg: f.pielKg == null ? '' : String(f.pielKg),
  pepKg: f.pepKg == null ? '' : String(f.pepKg),
  pecKg: f.pecKg == null ? '' : String(f.pecKg),
  motivo: '',
});

const fmtFechaHora = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const mostrarValor = (campo: string, v: string | null) => (v == null || v === '' ? '—' : campo === 'fecha' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtFecha(v) : v);

export function EditarLoteDialog({ lote, puedeEditar, onCerrar }: { lote: FilaConsolidado | null; puedeEditar: boolean; onCerrar: () => void }) {
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editar = useEditarConsolidado();
  const ediciones = useEdicionesConsolidado(lote?.id ?? null);

  useEffect(() => {
    setForm(lote ? aForm(lote) : null);
    setError(null);
  }, [lote]);
  useEffect(() => {
    if (!lote) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lote, onCerrar]);

  const cambios = useMemo<EditarConsolidado>(() => {
    if (!lote || !form) return {};
    const base = aForm(lote);
    const out: EditarConsolidado = {};
    const texto = (k: 'proveedor' | 'firmador' | 'cliente' | 'procedencia' | 'municipio' | 'guia') => {
      if (form[k].trim() !== base[k]) out[k] = form[k].trim() ? form[k].trim() : null;
    };
    (['proveedor', 'firmador', 'cliente', 'procedencia', 'municipio', 'guia'] as const).forEach(texto);
    if (form.fecha !== base.fecha && /^\d{4}-\d{2}-\d{2}$/.test(form.fecha)) out.fecha = form.fecha;
    (['novillo', 'novilla', 'vaca', 'toro', 'bufalo'] as const).forEach((k) => {
      if (form[k] !== base[k] && form[k] !== '') out[k] = Number(form[k]);
    });
    (['lote', 'pielKg', 'pepKg', 'pecKg'] as const).forEach((k) => {
      if (form[k] !== base[k]) out[k] = form[k] === '' ? null : Number(form[k]);
    });
    if (form.motivo.trim()) out.motivo = form.motivo.trim();
    return out;
  }, [lote, form]);
  const nCambios = Object.keys(cambios).filter((k) => k !== 'motivo').length;

  if (!lote || !form) return null;
  const reses = ['novillo', 'novilla', 'vaca', 'toro', 'bufalo'].reduce((s, k) => s + (Number(form[k as keyof Form]) || 0), 0);
  const pep = Number(form.pepKg), pec = Number(form.pecKg);
  const rnd = pep > 0 && pec > 0 ? (pec / pep) * 100 : null;

  const guardar = async () => {
    if (!nCambios) return;
    setError(null);
    try {
      await editar.mutateAsync({ id: lote.id, cambios });
      onCerrar();
    } catch (e) {
      const r = (e as { response?: { data?: { message?: string | string[] } } }).response?.data?.message;
      setError(Array.isArray(r) ? r.join(' ') : (r ?? 'No se pudo guardar la corrección.'));
    }
  };

  const campo = (k: keyof Form, etiqueta: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label key={k} className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
      <span>{etiqueta}</span>
      <Input value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} disabled={!puedeEditar} className={cn('h-8 text-sm', props.type === 'number' && 'text-right tabular-nums')} {...props} />
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !editar.isPending && onCerrar()}>
      <div role="dialog" aria-modal aria-labelledby="editar-lote-titulo" className="scrollbar-app max-h-full w-full max-w-3xl overflow-y-auto rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div>
            <h2 id="editar-lote-titulo" className="text-base font-semibold">
              {puedeEditar ? 'Corregir lote del histórico' : 'Lote del histórico'}
            </h2>
            <p className="text-xs text-muted-foreground">
              {fmtFecha(lote.fecha)} · lote {lote.lote ?? '—'} · {lote.proveedor ?? '—'}
              {lote.deOrden && ` · generado desde la OB${lote.ob}`}
            </p>
          </div>
          <button type="button" onClick={onCerrar} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Cerrar">
            <X className="size-4" />
          </button>
        </div>

        <div className="grid gap-3 px-4 py-4 sm:px-5">
          {lote.deOrden && <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">Este lote lo generó SIGPRO al terminar Canal Caliente de la OB{lote.ob}; se corrige en la orden (Pieles / Canal Caliente), no aquí.</p>}
          {!puedeEditar && !lote.deOrden && <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">Solo lectura: no tienes la acción “editar” de este módulo (Configuración → Permisos).</p>}
          <div className="grid gap-3 sm:grid-cols-3">
            {campo('fecha', 'Fecha', { type: 'date' })}
            {campo('lote', 'Lote', { type: 'number', min: 1, step: 1 })}
            {campo('guia', 'Guía ICA')}
            {campo('proveedor', 'Proveedor')}
            {campo('firmador', 'Firmador')}
            {campo('cliente', 'Cliente')}
            {campo('procedencia', 'Procedencia (finca)')}
            {campo('municipio', 'Municipio')}
          </div>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
            {campo('novillo', 'Novillo', { type: 'number', min: 0, step: 1 })}
            {campo('novilla', 'Novilla', { type: 'number', min: 0, step: 1 })}
            {campo('vaca', 'Vaca', { type: 'number', min: 0, step: 1 })}
            {campo('toro', 'Toro', { type: 'number', min: 0, step: 1 })}
            {campo('bufalo', 'Búfalo(a)', { type: 'number', min: 0, step: 1 })}
            <div className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              <span>Total reses</span>
              <div className={cn('flex h-8 items-center justify-end rounded-md border border-border bg-muted/40 px-3 text-sm font-semibold tabular-nums', reses <= 0 && 'text-destructive')}>{reses}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {campo('pielKg', 'Piel (kg)', { type: 'number', min: 0, step: 1 })}
            {campo('pepKg', 'PEP (kg)', { type: 'number', min: 0, step: 0.01 })}
            {campo('pecKg', 'PEC (kg)', { type: 'number', min: 0, step: 0.01 })}
            <div className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              <span>Rendimiento</span>
              <div className={cn('flex h-8 items-center justify-end rounded-md border border-border bg-muted/40 px-3 text-sm font-semibold tabular-nums', rnd != null && (rnd < 45 || rnd > 62) && 'text-amber-700')}>{rnd == null ? '—' : `${rnd.toFixed(1)} %`}</div>
            </div>
          </div>
          {puedeEditar && !lote.deOrden && campo('motivo', 'Motivo de la corrección (opcional, queda en el historial)', { placeholder: 'Ej. peso mal digitado en la planilla' })}
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          {puedeEditar && !lote.deOrden && (
            <div className="flex items-center justify-end gap-2">
              <span className="mr-auto text-xs text-muted-foreground">{nCambios ? `${nCambios} ${nCambios === 1 ? 'campo cambia' : 'campos cambian'}` : 'Sin cambios'}</span>
              <Button type="button" variant="outline" onClick={onCerrar} disabled={editar.isPending}>
                Cancelar
              </Button>
              <Button type="button" onClick={() => void guardar()} disabled={!nCambios || reses <= 0 || editar.isPending}>
                {editar.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
                Guardar corrección
              </Button>
            </div>
          )}
        </div>

        <div className="border-t border-border px-4 py-3 sm:px-5">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <History className="size-3.5" /> Historial de cambios
          </h3>
          {ediciones.isLoading ? (
            <p className="py-3 text-xs text-muted-foreground">Cargando…</p>
          ) : !ediciones.data?.length ? (
            <p className="py-3 text-xs text-muted-foreground">Este lote no tiene correcciones: está como se cargó.</p>
          ) : (
            <ul className="mt-2 divide-y divide-border text-xs">
              {ediciones.data.map((e) => (
                <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5">
                  <span className="w-28 shrink-0 tabular-nums text-muted-foreground">{fmtFechaHora(e.fecha)}</span>
                  <span className="font-medium">{e.usuario}</span>
                  <span>
                    {NOMBRE_CAMPO[e.campo] ?? e.campo}: <s className="text-muted-foreground">{mostrarValor(e.campo, e.valorAnterior)}</s> → <b>{mostrarValor(e.campo, e.valorNuevo)}</b>
                  </span>
                  {e.motivo && <span className="basis-full pl-[7.75rem] italic text-muted-foreground">“{e.motivo}”</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
