import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarClock, CheckCircle2, ClipboardCheck, FileText, Link2, MessageCircle, Scale, TrendingDown, TrendingUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/auth-context';
import { generarTablaPdf, type TablaExport } from '@/features/inventario/inventario-producto-export';
import { fmtDiaCorto, fmtEntero, fmtKgTexto, fmtMesCorto, fmtPct } from './formato';
import { BarraRanking, Dato, Proceso, Seccion, SinDatos } from './ui';
import type { Control, Ejecutivo, HistoriaAlertas, Kpi, Perdidas, Previsto, ResumenPeriodo, Tendencias } from './api';

/* Dashboard 2.0: resumen ejecutivo con deltas y semáforo, dónde se va el kilo, semana y mes,
 * lo que viene, control y disciplina. Cada bloque carga por su lado (hooks en api.ts). */

const kgTxt = (n: number) => fmtKgTexto(n);
const fmtVal = (k: Kpi, v: number | null) => (v == null ? '—' : k.unidad === '%' ? `${v.toFixed(k.decimales)} %` : k.unidad === 'kg' ? kgTxt(v) : fmtEntero(Math.round(v)));
const Delta = ({ pct, bueno, etiqueta }: { pct: number | null; bueno: boolean; etiqueta: string }) => {
  if (pct == null) return <span className="text-[11px] text-muted-foreground">{etiqueta}: —</span>;
  const positivo = pct >= 0;
  const ok = positivo === bueno || Math.abs(pct) < 3;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-[11px] font-medium', Math.abs(pct) < 3 ? 'text-muted-foreground' : ok ? 'text-emerald-700' : 'text-red-700')} title={etiqueta}>
      {positivo ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
      {positivo ? '+' : ''}
      {pct.toFixed(0)} % {etiqueta}
    </span>
  );
};
const nombreDia = (f: string) => ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][new Date(`${f}T00:00:00`).getDay()];
const Cargando = () => <div className="h-24 animate-pulse rounded-lg bg-muted/40" />;
const Err = ({ texto }: { texto: string }) => <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{texto}</p>;

/* ───────────── 1 · Resumen ejecutivo ───────────── */

export function ResumenEjecutivo({ e, cargando, error, historia, alertas }: { e?: Ejecutivo; cargando: boolean; error: boolean; historia?: HistoriaAlertas; alertas?: { nivel: string }[] }) {
  const { user } = useAuth();
  const [copiado, setCopiado] = useState<'wa' | 'link' | null>(null);
  if (cargando && !e) return <Cargando />;
  if (error || !e) return <Err texto="No se pudo cargar el resumen ejecutivo." />;
  const tono = e.semaforo === 'critico' ? 'border-red-300 bg-red-50/70' : e.semaforo === 'atencion' ? 'border-amber-300 bg-amber-50/70' : 'border-emerald-300 bg-emerald-50/70';
  const criticas = alertas?.filter((a) => a.nivel === 'critica').length ?? 0;
  const atencion = alertas?.filter((a) => a.nivel === 'atencion').length ?? 0;
  const copiar = async (que: 'wa' | 'link') => {
    const texto = que === 'wa' ? textoParteDelDia(e, historia, alertas) : window.location.href;
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(que);
      setTimeout(() => setCopiado(null), 1800);
    } catch {
      /* portapapeles no disponible */
    }
  };
  const pdf = async () => {
    const { doc, nombre } = await generarTablaPdf(tablaEjecutiva(e, historia, alertas), user?.fullName ?? '');
    const url = URL.createObjectURL(doc.output('blob'));
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5_000);
  };
  const k = e.kpis;
  const orden: (keyof Ejecutivo['kpis'])[] = ['animales', 'kgCanal', 'rendCanal', 'kgDesposte', 'rendDesposte', 'kgDespachado', 'merma'];
  return (
    <section aria-label="Resumen ejecutivo" className={cn('rounded-xl border p-4', tono)}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex items-center gap-2">
          {e.semaforo === 'bien' ? <CheckCircle2 className="size-6 text-emerald-700" /> : <AlertTriangle className={cn('size-6', e.semaforo === 'critico' ? 'text-red-700' : 'text-amber-700')} />}
          <div>
            <p className="text-sm font-semibold">{e.semaforo === 'bien' ? 'La planta va bien' : e.semaforo === 'critico' ? 'Hay cosas que resolver hoy' : 'Hay cosas que mirar'}</p>
            <p className="text-xs text-muted-foreground">
              {criticas} crítica(s) · {atencion} de atención · {e.pendientes.total} orden(es) abiertas de días anteriores
              {historia?.resueltas.length ? ` · ${historia.resueltas.length} alerta(s) resueltas desde ayer` : ''}
              {e.cliente.concepto ? ` · filtro: ${e.cliente.concepto}` : ''}
            </p>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" onClick={() => void copiar('wa')} title="Copiar parte del día para WhatsApp" className="rounded-md p-1.5 hover:bg-black/5">
            <MessageCircle className={cn('size-5', copiado === 'wa' ? 'text-emerald-600' : 'text-emerald-700')} />
          </button>
          <button type="button" onClick={() => void pdf()} title="PDF ejecutivo de una página" className="rounded-md p-1.5 hover:bg-black/5">
            <FileText className="size-5 text-red-700" />
          </button>
          <button type="button" onClick={() => void copiar('link')} title="Copiar enlace a esta jornada" className="rounded-md p-1.5 hover:bg-black/5">
            <Link2 className={cn('size-5', copiado === 'link' && 'text-emerald-600')} />
          </button>
        </div>
      </div>
      {e.razones.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {e.razones.map((r) => (
            <li key={r.texto} className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', r.nivel === 'critica' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900')}>
              {r.texto}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {orden.map((key) => {
          const x = k[key];
          return (
            <div key={key} className="rounded-lg border border-border/70 bg-card px-3 py-2">
              <p className="truncate text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{x.etiqueta}</p>
              <p className="text-lg font-semibold tabular-nums">{fmtVal(x, x.hoy)}</p>
              {x.hoy ? (
                <div className="flex flex-col">
                  <Delta pct={x.dAyer} bueno={x.subirEsBueno} etiqueta="vs ayer" />
                  <Delta pct={x.dSemana} bueno={x.subirEsBueno} etiqueta={`vs ${nombreDia(e.fecha)} pasado`} />
                  <Delta pct={x.dProm} bueno={x.subirEsBueno} etiqueta="vs prom. 30 d" />
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">sin actividad en la jornada</p>
              )}
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                ayer {fmtVal(x, x.ayer)} · prom. {fmtVal(x, x.prom30)}
                {key === 'merma' && e.mermaEsperadaHoy != null ? ` · esperada ${e.mermaEsperadaHoy} %` : ''}
              </p>
            </div>
          );
        })}
      </div>
      {e.inventario && (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6 text-sm">
          <Link to="/inventario/general-productos" className="rounded-lg border border-border/70 bg-card px-3 py-2 hover:shadow-sm">
            <p className="text-[11px] uppercase text-muted-foreground">Productos en bodega</p>
            <p className="font-semibold tabular-nums">{kgTxt(e.inventario.productosKg)}</p>
            <p className="text-[11px] text-muted-foreground">{fmtEntero(e.inventario.productosUnds)} piezas</p>
          </Link>
          <Link to="/inventario/general-canales/cliente" className="rounded-lg border border-border/70 bg-card px-3 py-2 hover:shadow-sm">
            <p className="text-[11px] uppercase text-muted-foreground">Canales en cava</p>
            <p className="font-semibold tabular-nums">{fmtEntero(e.inventario.canalesPiezas)} pzas</p>
            <p className="text-[11px] text-muted-foreground">{kgTxt(e.inventario.canalesKg)} ≈ {kgTxt(e.inventario.canalesKgFrio)} frío</p>
          </Link>
          <Link to="/inventario/general-productos?f=vencidas" className={cn('rounded-lg border px-3 py-2 hover:shadow-sm', e.inventario.riesgoKg ? 'border-red-200 bg-red-50/70' : 'border-border/70 bg-card')}>
            <p className="text-[11px] uppercase text-muted-foreground">Kg en riesgo</p>
            <p className="font-semibold tabular-nums">{kgTxt(e.inventario.riesgoKg)}</p>
            <p className="text-[11px] text-muted-foreground">vencido {kgTxt(e.inventario.vencidasKg)} · ≤3 d {kgTxt(e.inventario.porVencerKg)} · canales &gt;7 d {kgTxt(e.inventario.antiguasKg)}</p>
          </Link>
          <Link to="/inventario/general-canales/cliente" className={cn('rounded-lg border px-3 py-2 hover:shadow-sm', e.inventario.sinCava ? 'border-red-200 bg-red-50/70' : 'border-border/70 bg-card')}>
            <p className="text-[11px] uppercase text-muted-foreground">Canales sin cava</p>
            <p className="font-semibold tabular-nums">{e.inventario.sinCava}</p>
            <p className="text-[11px] text-muted-foreground">pesadas y no ubicadas</p>
          </Link>
          <div className="rounded-lg border border-border/70 bg-card px-3 py-2">
            <p className="text-[11px] uppercase text-muted-foreground">Cadena de hoy</p>
            <p className="text-[11px] tabular-nums text-foreground/80">pie {kgTxt(e.cadenaHoy.kgPie)} → canal {kgTxt(e.cadenaHoy.kgCaliente)} → desposte {kgTxt(e.cadenaHoy.kgDesposte)} → despacho {kgTxt(e.cadenaHoy.kgDespachado)}</p>
          </div>
          <Link to="/orden-produccion/listar" className={cn('rounded-lg border px-3 py-2 hover:shadow-sm', e.pendientes.total ? 'border-amber-200 bg-amber-50/70' : 'border-border/70 bg-card')}>
            <p className="text-[11px] uppercase text-muted-foreground">Abiertas de otros días</p>
            <p className="font-semibold tabular-nums">{e.pendientes.total}</p>
            <p className="text-[11px] text-muted-foreground">OB {e.pendientes.ob} · OP {e.pendientes.op} · OT {e.pendientes.ot} · DC {e.pendientes.dc}</p>
          </Link>
        </div>
      )}
    </section>
  );
}

export function textoParteDelDia(e: Ejecutivo, historia?: HistoriaAlertas, alertas?: { nivel: string; titulo?: string }[]) {
  const k = e.kpis;
  const v = (x: Kpi) => `${fmtVal(x, x.hoy)}${x.dProm != null ? ` (${x.dProm > 0 ? '+' : ''}${x.dProm.toFixed(0)} % vs prom.)` : ''}`;
  const l = [`*Parte del día · ${e.fecha}*${e.cliente.concepto ? ` · ${e.cliente.concepto}` : ''}`, `${e.semaforo === 'bien' ? '🟢 La planta va bien' : e.semaforo === 'critico' ? '🔴 Hay cosas que resolver' : '🟠 Hay cosas que mirar'}`];
  l.push(`Sacrificados: ${v(k.animales)} · Canal caliente: ${v(k.kgCanal)} · Rend. canal: ${v(k.rendCanal)}`);
  l.push(`Desposte: ${v(k.kgDesposte)} · Rend. desposte: ${v(k.rendDesposte)} · Despachado: ${v(k.kgDespachado)}`);
  if (k.merma.hoy != null) l.push(`Merma en frío: ${k.merma.hoy} % (esperada ${e.mermaEsperadaHoy ?? '—'} %)`);
  if (e.inventario) l.push(`Inventario: ${kgTxt(e.inventario.productosKg)} de producto · ${fmtEntero(e.inventario.canalesPiezas)} canales (${kgTxt(e.inventario.canalesKg)}) · en riesgo ${kgTxt(e.inventario.riesgoKg)}${e.inventario.sinCava ? ` · ⚠ ${e.inventario.sinCava} canales sin cava` : ''}`);
  if (e.razones.length) l.push('', ...e.razones.map((r) => `${r.nivel === 'critica' ? '🔴' : '🟠'} ${r.texto}`));
  const criticas = alertas?.filter((a) => a.nivel === 'critica') ?? [];
  if (criticas.length) l.push('', `*Alertas críticas (${criticas.length}):*`, ...criticas.slice(0, 6).map((a) => `• ${a.titulo ?? ''}${historia?.historia.find((h) => h.id === (a as { id?: string }).id)?.diasSeguidos ? ` (${historia.historia.find((h) => h.id === (a as { id?: string }).id)!.diasSeguidos}.º día)` : ''}`));
  if (historia?.resueltas.length) l.push('', `✅ Resueltas desde ayer: ${historia.resueltas.map((r) => r.titulo).join(' · ')}`);
  if (e.pendientes.total) l.push('', `Órdenes abiertas de días anteriores: ${e.pendientes.total} (OB ${e.pendientes.ob} · OP ${e.pendientes.op} · OT ${e.pendientes.ot} · DC ${e.pendientes.dc})`);
  return l.join('\n');
}

function tablaEjecutiva(e: Ejecutivo, historia?: HistoriaAlertas, alertas?: { nivel: string; titulo?: string; detalle?: string; id?: string }[]): TablaExport {
  const k = e.kpis;
  const filas = (Object.keys(k) as (keyof typeof k)[]).map((key) => [k[key].etiqueta, fmtVal(k[key], k[key].hoy), fmtVal(k[key], k[key].ayer), fmtVal(k[key], k[key].semanaPasada), fmtVal(k[key], k[key].prom30), k[key].dProm == null ? '—' : `${k[key].dProm! > 0 ? '+' : ''}${k[key].dProm} %`]);
  const resumen: [string, string][] = [['Estado', e.semaforo === 'bien' ? 'Va bien' : e.semaforo === 'critico' ? 'Crítico' : 'Atención'], ['Alertas críticas', String(alertas?.filter((a) => a.nivel === 'critica').length ?? 0)], ['Abiertas de otros días', String(e.pendientes.total)]];
  if (e.inventario) resumen.push(['Producto en bodega', kgTxt(e.inventario.productosKg)], ['Canales en cava', `${fmtEntero(e.inventario.canalesPiezas)} · ${kgTxt(e.inventario.canalesKg)}`], ['Kg en riesgo', kgTxt(e.inventario.riesgoKg)]);
  const alertasFilas = (alertas ?? []).filter((a) => a.nivel !== 'bien').map((a) => [a.nivel === 'critica' ? 'CRÍTICA' : a.nivel === 'atencion' ? 'Atención' : 'Info', `${a.titulo ?? ''}${historia?.historia.find((h) => h.id === a.id)?.diasSeguidos ? ` (${historia.historia.find((h) => h.id === a.id)!.diasSeguidos}.º día)` : ''}`, a.detalle ?? '', '', '', '']);
  return {
    titulo: `PARTE EJECUTIVO · ${e.fecha}${e.cliente.concepto ? ` · ${e.cliente.concepto}` : ''}`,
    contexto: [...e.razones.map((r) => `${r.nivel === 'critica' ? '● ' : '○ '}${r.texto}`), `Cadena de hoy: pie ${kgTxt(e.cadenaHoy.kgPie)} → canal ${kgTxt(e.cadenaHoy.kgCaliente)} → desposte ${kgTxt(e.cadenaHoy.kgDesposte)} → despacho ${kgTxt(e.cadenaHoy.kgDespachado)}`],
    resumen,
    columnas: [{ titulo: 'Indicador', ancho: 26, align: 'left' }, { titulo: 'Hoy', ancho: 14 }, { titulo: 'Ayer', ancho: 14 }, { titulo: 'Semana pasada', ancho: 14 }, { titulo: 'Prom. 30 d', ancho: 14 }, { titulo: 'vs prom.', ancho: 10 }],
    filas: [...filas, ...(alertasFilas.length ? [['ALERTAS', '', '', '', '', ''], ...alertasFilas] : [])],
    nombre: `parte-ejecutivo-${e.fecha}`,
  };
}

/* ───────────── 2 · Pérdidas y rendimientos ───────────── */

export function SeccionPerdidas({ q }: { q: { data?: Perdidas; isLoading: boolean; isError: boolean } }) {
  const d = q.data;
  return (
    <Proceso id="perdidas" icono={Scale} titulo="Dónde se va el kilo" resumen={d ? `${kgTxt(d.totalPerdidoKg)} perdidos o en riesgo esta semana · rendimiento canal ${fmtPct(d.cadena.semana.rendCanal)} · desposte ${fmtPct(d.cadena.semana.rendDesposte)} · merma ${fmtPct(d.cadena.semana.merma, 2)}` : '…'}>
      {q.isLoading && !d ? <Cargando /> : q.isError || !d ? <Err texto="No se pudo cargar el análisis de pérdidas." /> : <CuerpoPerdidas d={d} />}
    </Proceso>
  );
}
function Cadena({ c, titulo }: { c: Perdidas['cadena']['semana']; titulo: string }) {
  const pasos = [
    { n: 'En pie', kg: c.kgPie, sub: `${fmtEntero(c.animales)} animales · ${c.lotes} lotes` },
    { n: 'Canal caliente', kg: c.kgCaliente || c.kgCanal, sub: `rend. ${fmtPct(c.rendCanal)}` },
    { n: 'Canal fría (pesadas)', kg: c.mermaFrio, sub: c.mermaCaliente ? `merma ${fmtPct(c.merma, 2)} vs ${fmtPct(c.mermaEsperada, 2)} esperada` : 'sin pesaje en frío' },
    { n: 'Entró a desposte', kg: c.kgEntradaDesposte, sub: `${fmtEntero(c.canalesProceso)} canales` },
    { n: 'Etiquetado', kg: c.kgDesposte, sub: `rend. ${fmtPct(c.rendDesposte)} · ${fmtEntero(c.etiquetas)} etiquetas` },
    { n: 'Despachado', kg: c.kgDespachado, sub: `${fmtEntero(c.despachos)} órdenes` },
  ];
  const max = Math.max(1, ...pasos.map((p) => p.kg));
  return (
    <Seccion titulo={titulo} nota="kg en cada eslabón de la cadena">
      <div className="flex flex-col gap-1.5">
        {pasos.map((p) => (
          <BarraRanking key={p.n} label={p.n} valor={p.kg} max={max} texto={kgTxt(p.kg)} sub={p.sub} />
        ))}
      </div>
    </Seccion>
  );
}
function CuerpoPerdidas({ d }: { d: Perdidas }) {
  const max = Math.max(1, ...d.perdidas.map((p) => p.kg));
  return (
    <>
      <div className="grid gap-6 xl:grid-cols-3">
        <Seccion titulo="Kilos perdidos o en riesgo" nota={`semana ${fmtDiaCorto(d.desde)} – ${fmtDiaCorto(d.fecha)} · ${kgTxt(d.totalPerdidoKg)}`}>
          <div className="flex flex-col gap-2">
            {d.perdidas.map((p) => (
              <Link key={p.clave} to={p.ruta} className="rounded-md hover:bg-accent/50">
                <BarraRanking label={p.titulo} valor={p.kg} max={max} texto={kgTxt(p.kg)} sub={p.detalle} tono={p.kg > 0 ? 'ambar' : 'gris'} />
              </Link>
            ))}
          </div>
        </Seccion>
        <Cadena c={d.cadena.semana} titulo="Cadena de la semana" />
        <Seccion titulo="Tendencia 30 días" nota="rendimiento canal · desposte · merma, con banda normal (media ± desviación)">
          <div className="grid gap-3 text-sm">
            {(['rendCanal', 'rendDesposte', 'merma'] as const).map((k) => {
              const b = d.bandas[k];
              const serie = d.serie.filter((s) => s[k] != null);
              const ult = serie[serie.length - 1]?.[k] ?? null;
              const fuera = b && ult != null && b.inferior != null && b.superior != null && (ult < b.inferior || ult > b.superior);
              const titulo = k === 'rendCanal' ? 'Rendimiento en canal' : k === 'rendDesposte' ? 'Rendimiento desposte' : 'Merma en frío';
              return (
                <div key={k}>
                  <div className="flex items-baseline justify-between">
                    <span className="font-medium">{titulo}</span>
                    <span className={cn('tabular-nums', fuera ? 'font-semibold text-red-700' : 'text-muted-foreground')}>
                      último {fmtPct(ult, 2)} · media {fmtPct(b?.media ?? null, 2)} {b?.inferior != null ? `(${b.inferior}–${b.superior})` : ''}
                    </span>
                  </div>
                  <div className="mt-1 flex h-10 items-end gap-px">
                    {serie.slice(-30).map((s) => {
                      const v = s[k]!;
                      const lo = b?.inferior ?? v;
                      const hi = b?.superior ?? v;
                      const malo = k === 'merma' ? v > hi : v < lo;
                      const minV = Math.min(...serie.map((x) => x[k]!));
                      const maxV = Math.max(...serie.map((x) => x[k]!));
                      const h = maxV > minV ? 15 + ((v - minV) / (maxV - minV)) * 85 : 60;
                      return <span key={s.dia} title={`${fmtDiaCorto(s.dia)}: ${v} %`} className={cn('flex-1 rounded-t', malo ? 'bg-red-400' : 'bg-primary/60')} style={{ height: `${h}%` }} />;
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </Seccion>
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Seccion titulo="Rendimiento por cliente" nota="30 días · desviación frente al promedio de la planta">
          {d.rendClientes.length ? (
            <div className="flex flex-col gap-1.5">
              {d.rendClientes.slice(0, 8).map((c) => (
                <BarraRanking key={c.cliente} label={c.cliente} valor={c.rendimiento ?? 0} max={Math.max(...d.rendClientes.map((x) => x.rendimiento ?? 0), 1)} texto={fmtPct(c.rendimiento)} sub={`${fmtEntero(c.animales)} animales · ${c.lotes} lotes · ${c.desviacion == null ? '' : `${c.desviacion > 0 ? '+' : ''}${c.desviacion} pts`}`} tono={c.desviacion != null && c.desviacion < -1 ? 'ambar' : 'primario'} />
              ))}
            </div>
          ) : (
            <SinDatos texto="Sin lotes con peso en pie en 30 días." />
          )}
        </Seccion>
        <Seccion titulo="Lotes con menor rendimiento esta semana" nota={`frente a ${fmtPct(d.cadena.mes30.rendCanal)} de promedio 30 d`}>
          {d.lotesSemana.length ? (
            <table className="w-full text-sm">
              <tbody className="divide-y divide-border">
                {d.lotesSemana.map((l, i) => (
                  <tr key={`${l.fecha}-${l.lote}-${i}`} className="tabular-nums">
                    <td className="py-1 pr-2 text-muted-foreground">{fmtDiaCorto(l.fecha)}</td>
                    <td className="py-1 pr-2">{l.obId ? <Link to={`/recibo-materia-prima/editar-canal-caliente/${l.obId}`} className="text-primary hover:underline">OB{l.lote ?? '—'}</Link> : `Lote ${l.lote ?? '—'}`}</td>
                    <td className="max-w-40 truncate py-1 pr-2" title={`${l.cliente}${l.proveedor ? ` · ${l.proveedor}` : ''}`}>{l.cliente}</td>
                    <td className="py-1 pr-2 text-right">{l.animales}</td>
                    <td className={cn('py-1 text-right font-semibold', (l.desviacion ?? 0) < -1.5 && 'text-red-700')}>{fmtPct(l.rendimiento)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <SinDatos texto="Sin lotes con peso en pie y canal esta semana." />
          )}
          {d.mejoresLotes.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Mejores: {d.mejoresLotes.map((l) => `OB${l.lote ?? '—'} ${fmtPct(l.rendimiento)}`).join(' · ')}</p>}
        </Seccion>
        <Seccion titulo="OP con rendimiento bajo" nota={`${d.ops7} OP esta semana · promedio 30 d ${fmtPct(d.rendOP30)}`}>
          {d.opsBajas.length ? (
            <table className="w-full text-sm">
              <tbody className="divide-y divide-border">
                {d.opsBajas.map((o) => (
                  <tr key={o.id} className="tabular-nums">
                    <td className="py-1 pr-2">
                      <Link to={`/orden-produccion/informe-desposte/${o.id}`} className="font-semibold text-primary hover:underline">
                        OP{o.op}
                      </Link>
                    </td>
                    <td className="py-1 pr-2 text-muted-foreground">{fmtDiaCorto(o.fecha)}</td>
                    <td className="max-w-36 truncate py-1 pr-2">{o.cliente}</td>
                    <td className="py-1 pr-2 text-right">{kgTxt(o.kgCanal)}</td>
                    <td className="py-1 pr-2 text-right font-semibold text-red-700">{fmtPct(o.rendimiento)}</td>
                    <td className="py-1 text-right text-muted-foreground">−{kgTxt(o.kgFaltantes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <SinDatos texto="Todas las OP de la semana están dentro del rango." />
          )}
        </Seccion>
      </div>
    </>
  );
}

/* ───────────── 3 · Semana y mes ───────────── */

function Comparativo({ titulo, nota, a, b, etiquetaA, etiquetaB }: { titulo: string; nota: string; a: ResumenPeriodo; b: ResumenPeriodo; etiquetaA: string; etiquetaB: string }) {
  const filas: { n: string; va: number; vb: number; fmt: (v: number) => string; bueno?: boolean }[] = [
    { n: 'Animales', va: a.animales, vb: b.animales, fmt: (v) => fmtEntero(v) },
    { n: 'Canal caliente', va: a.kgCanal, vb: b.kgCanal, fmt: kgTxt },
    { n: 'Desposte', va: a.kgDesposte, vb: b.kgDesposte, fmt: kgTxt },
    { n: 'Despachado', va: a.kgDespachado, vb: b.kgDespachado, fmt: kgTxt },
    { n: 'Rend. canal', va: a.rendCanal ?? 0, vb: b.rendCanal ?? 0, fmt: (v) => fmtPct(v || null) },
  ];
  return (
    <Seccion titulo={titulo} nota={nota}>
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="text-left font-medium" />
            <th className="text-right font-medium">{etiquetaA}</th>
            <th className="text-right font-medium">{etiquetaB}</th>
            <th className="text-right font-medium">Dif.</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map((f) => {
            const p = f.vb ? ((f.va - f.vb) / f.vb) * 100 : null;
            return (
              <tr key={f.n} className="tabular-nums">
                <td className="py-1.5">{f.n}</td>
                <td className="py-1.5 text-right font-semibold">{f.fmt(f.va)}</td>
                <td className="py-1.5 text-right text-muted-foreground">{f.fmt(f.vb)}</td>
                <td className={cn('py-1.5 text-right', p == null ? 'text-muted-foreground' : p >= 0 ? 'text-emerald-700' : 'text-red-700')}>{p == null ? '—' : `${p > 0 ? '+' : ''}${p.toFixed(0)} %`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-1 text-[11px] text-muted-foreground">
        {a.diasActivos} día(s) activos vs {b.diasActivos}
      </p>
    </Seccion>
  );
}
export function SeccionTendencias({ q }: { q: { data?: Tendencias; isLoading: boolean; isError: boolean } }) {
  const d = q.data;
  return (
    <Proceso id="tendencias" icono={CalendarClock} titulo="Semana y mes" resumen={d ? `Semana: ${fmtEntero(d.semana.actual.animales)} animales · ${kgTxt(d.semana.actual.kgDesposte)} desposte · ${kgTxt(d.semana.actual.kgDespachado)} despachado · proyección del mes ${fmtEntero(d.mes.proyeccion.animales)} animales` : '…'}>
      {q.isLoading && !d ? (
        <Cargando />
      ) : q.isError || !d ? (
        <Err texto="No se pudo cargar semana y mes." />
      ) : (
        <>
          <div className="grid gap-6 xl:grid-cols-3">
            <Comparativo titulo="Últimos 7 días vs 7 anteriores" nota={`desde ${fmtDiaCorto(d.semana.desde)}`} a={d.semana.actual} b={d.semana.anterior} etiquetaA="Esta semana" etiquetaB="Anterior" />
            <Comparativo titulo="Mes actual vs anterior (mismos días)" nota={`${fmtMesCorto(d.mes.inicio.slice(0, 7))} hasta hoy frente a ${fmtMesCorto(d.mes.mesAnterior)} al mismo día`} a={d.mes.actual} b={d.mes.anteriorMismoDia} etiquetaA="Este mes" etiquetaB="Mes ant." />
            <Seccion titulo="Proyección al cierre del mes" nota={`al ritmo de ${d.mes.proyeccion.habilesTranscurridos} de ${d.mes.proyeccion.habilesMes} días hábiles · mes anterior completo como referencia`}>
              <div className="grid grid-cols-2 gap-2">
                <Dato etiqueta="Animales" valor={`${fmtEntero(d.mes.proyeccion.animales)} · ant. ${fmtEntero(d.mes.anteriorCompleto.animales)}`} />
                <Dato etiqueta="Canal caliente" valor={`${kgTxt(d.mes.proyeccion.kgCanal)} · ant. ${kgTxt(d.mes.anteriorCompleto.kgCanal)}`} />
                <Dato etiqueta="Desposte" valor={`${kgTxt(d.mes.proyeccion.kgDesposte)} · ant. ${kgTxt(d.mes.anteriorCompleto.kgDesposte)}`} />
                <Dato etiqueta="Despachado" valor={`${kgTxt(d.mes.proyeccion.kgDespachado)} · ant. ${kgTxt(d.mes.anteriorCompleto.kgDespachado)}`} />
              </div>
              <p className="mt-3 text-sm">
                Hoy es <span className="font-semibold">{d.hoyVsTipico.dia}</span>: típico {fmtEntero(d.hoyVsTipico.animalesTipico)} animales · {kgTxt(d.hoyVsTipico.kgDesposteTipico)} desposte · {kgTxt(d.hoyVsTipico.kgDespachadoTipico)} despacho; hoy {fmtEntero(d.hoyVsTipico.animales)} · {kgTxt(d.hoyVsTipico.kgDesposte)} · {kgTxt(d.hoyVsTipico.kgDespachado)}.
              </p>
            </Seccion>
          </div>
          <div className="grid gap-6 xl:grid-cols-3">
            <Seccion titulo="Carga típica por día de la semana" nota="promedio de las últimas 8 semanas (días con actividad)">
              <div className="flex flex-col gap-1.5">
                {d.patron.filter((p) => p.semanas).map((p) => (
                  <BarraRanking key={p.dow} label={p.dia} valor={p.animales} max={Math.max(1, ...d.patron.map((x) => x.animales))} texto={`${p.animales} animales`} sub={`${kgTxt(p.kgDesposte)} desposte · ${kgTxt(p.kgDespachado)} despacho · ${p.semanas} sem.`} tono={p.dow === new Date(`${d.fecha}T00:00:00`).getDay() ? 'primario' : 'gris'} />
                ))}
              </div>
            </Seccion>
            <Seccion titulo="Últimos 12 meses" nota="animales · rendimiento en canal · kg desposte · kg despachado" className="xl:col-span-2">
              <div className="scrollbar-app overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="text-left font-medium">Mes</th>
                      <th className="text-right font-medium">Lotes</th>
                      <th className="text-right font-medium">Animales</th>
                      <th className="text-right font-medium">Kg pie</th>
                      <th className="text-right font-medium">Kg canal</th>
                      <th className="text-right font-medium">Rend.</th>
                      <th className="text-right font-medium">Kg desposte</th>
                      <th className="text-right font-medium">Kg despachado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {d.meses.map((m) => (
                      <tr key={m.mes} className="tabular-nums">
                        <td className="py-1">{fmtMesCorto(m.mes)}</td>
                        <td className="py-1 text-right">{fmtEntero(m.lotes)}</td>
                        <td className="py-1 text-right font-semibold">{fmtEntero(m.animales)}</td>
                        <td className="py-1 text-right text-muted-foreground">{kgTxt(m.kgPie)}</td>
                        <td className="py-1 text-right">{kgTxt(m.kgCaliente)}</td>
                        <td className={cn('py-1 text-right', m.rendimiento != null && m.rendimiento < 50 && 'font-semibold text-red-700')}>{fmtPct(m.rendimiento)}</td>
                        <td className="py-1 text-right">{m.kgDesposte ? kgTxt(m.kgDesposte) : '—'}</td>
                        <td className="py-1 text-right">{m.kgDespachado ? kgTxt(m.kgDespachado) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Seccion>
          </div>
        </>
      )}
    </Proceso>
  );
}

/* ───────────── 4 · Lo que viene ───────────── */

export function SeccionPrevisto({ q }: { q: { data?: Previsto; isLoading: boolean; isError: boolean } }) {
  const d = q.data;
  return (
    <Proceso id="previsto" icono={CalendarClock} titulo="Lo que viene" resumen={d ? `Mañana ${fmtEntero(d.beneficio.animalesManana)} animales programados · ${d.despacho.programadas.length} DC programadas · ${d.despacho.pendientesAlistar.length} DC por alistar · ${d.productos.vencen.length} producto(s) vencen en 3 días · ${d.productos.seAgotan.length} se agotan` : '…'}>
      {q.isLoading && !d ? (
        <Cargando />
      ) : q.isError || !d ? (
        <Err texto="No se pudo cargar lo que viene." />
      ) : (
        <div className="grid gap-6 xl:grid-cols-3">
          <Seccion titulo="Beneficio programado" nota={`mañana ${fmtDiaCorto(d.manana)} y 3 días`}>
            {d.beneficio.ordenes.length ? (
              <ul className="divide-y divide-border text-sm">
                {d.beneficio.ordenes.map((o) => (
                  <li key={o.id} className="flex items-center justify-between py-1.5">
                    <span>
                      <Link to={`/recibo-materia-prima/editar-canal-caliente/${o.id}`} className="font-semibold text-primary hover:underline">OB{o.ob}</Link> · {fmtDiaCorto(o.fecha)} · {o.cliente}
                    </span>
                    <span className="tabular-nums">{o.animales} animales{o.guias ? ` · ${o.guias} guía(s)` : ''}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <SinDatos texto="No hay órdenes de beneficio registradas para los próximos días." />
            )}
            {d.beneficio.guiasAbiertas.length > 0 && <p className="mt-2 text-xs text-amber-800">{d.beneficio.guiasAbiertas.length} guía(s) de recepción abiertas: {d.beneficio.guiasAbiertas.slice(0, 5).map((g) => `#${g.referencia} ${g.proveedor ?? g.cliente ?? ''} (${g.animales ?? '—'})`).join(' · ')}</p>}
          </Seccion>
          <Seccion titulo="Despacho" nota="programadas y pendientes de alistar">
            {d.despacho.programadas.length > 0 && (
              <ul className="divide-y divide-border text-sm">
                {d.despacho.programadas.map((x) => (
                  <li key={x.id} className="flex items-center justify-between py-1.5">
                    <span>
                      <Link to={`/despacho/listar/${x.id}`} className="font-semibold text-primary hover:underline">DC{x.dc}</Link> · {x.tipo} · {fmtDiaCorto(x.fecha)}
                    </span>
                    <span className="max-w-48 truncate text-muted-foreground">{x.tienda ?? x.cliente}</span>
                  </li>
                ))}
              </ul>
            )}
            {d.despacho.pendientesAlistar.length ? (
              <div className="mt-2">
                <p className="text-xs font-semibold text-amber-800">Por alistar ({d.despacho.pendientesAlistar.length})</p>
                <ul className="divide-y divide-border text-sm">
                  {d.despacho.pendientesAlistar.slice(0, 8).map((x) => (
                    <li key={x.id} className="flex items-center justify-between py-1">
                      <span>
                        <Link to={`/despacho/editar/${x.id}`} className="font-semibold text-primary hover:underline">DC{x.dc}</Link> · {x.tipo} · {x.cliente}
                      </span>
                      <span className={cn('tabular-nums', x.dias >= 2 && 'font-semibold text-red-700')}>{x.dias === 0 ? 'hoy' : `hace ${x.dias} d`}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              !d.despacho.programadas.length && <SinDatos texto="Nada programado ni pendiente." />
            )}
          </Seccion>
          <Seccion titulo="Desposte" nota="OP abiertas">
            {d.desposte.opsAbiertas.length ? (
              <ul className="divide-y divide-border text-sm">
                {d.desposte.opsAbiertas.slice(0, 8).map((o) => (
                  <li key={o.id} className="flex items-center justify-between py-1.5">
                    <span>
                      <Link to={`/orden-produccion/listar/desposte/${o.id}`} className="font-semibold text-primary hover:underline">OP{o.op}</Link> · {fmtDiaCorto(o.fecha)} · {o.cliente}
                    </span>
                    <span className={cn('tabular-nums', o.dias >= 1 && !o.etiquetas && 'font-semibold text-red-700')}>{o.etiquetas ? `${fmtEntero(o.etiquetas)} etq.` : 'sin arrancar'}{o.dias ? ` · ${o.dias} d` : ''}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <SinDatos texto="No hay OP abiertas." />
            )}
          </Seccion>
          <Seccion titulo="Productos que vencen en 3 días" nota={`${kgTxt(d.productos.porVencerKg)} en total`}>
            {d.productos.vencen.length ? (
              <div className="flex flex-col gap-1.5">
                {d.productos.vencen.map((p) => (
                  <BarraRanking key={`${p.cliente}-${p.codigo}`} label={`${p.codigo} ${p.producto}`} valor={p.porVencerKg} max={Math.max(1, ...d.productos.vencen.map((x) => x.porVencerKg))} texto={kgTxt(p.porVencerKg)} sub={`${p.cliente} · vence ${p.proximo ? fmtDiaCorto(p.proximo) : '—'}`} tono="ambar" />
                ))}
              </div>
            ) : (
              <SinDatos texto="Nada vence en los próximos 3 días." />
            )}
          </Seccion>
          <Seccion titulo="Productos que se agotan" nota="cobertura ≤ 3 días al ritmo de salida de 7 días">
            {d.productos.seAgotan.length ? (
              <div className="flex flex-col gap-1.5">
                {d.productos.seAgotan.map((p) => (
                  <BarraRanking key={`${p.cliente}-${p.codigo}`} label={`${p.codigo} ${p.producto}`} valor={3 - (p.cobertura ?? 0)} max={3} texto={`${p.cobertura} d`} sub={`${p.cliente} · stock ${kgTxt(p.kg)} · salen ${kgTxt(p.salida7Kg)}/7 d`} tono="ambar" />
                ))}
              </div>
            ) : (
              <SinDatos texto="Ningún producto con salida se agota en 3 días." />
            )}
          </Seccion>
          <Seccion titulo="Cavas y estaciones" nota="ocupación frente a la capacidad de la estación">
            <div className="flex flex-col gap-1.5">
              {d.canales.cavas.map((c) => (
                <BarraRanking key={c.cava} label={c.cava} valor={c.piezas} max={c.capacidad ?? Math.max(1, c.piezas)} texto={`${c.piezas}${c.capacidad ? ` / ${c.capacidad}` : ''}`} sub={c.ocupacion != null ? `${c.ocupacion} % ocupada` : 'sin capacidad definida'} tono={(c.ocupacion ?? 0) >= 85 ? 'ambar' : 'primario'} />
              ))}
            </div>
            {d.canales.pasanAntiguaManana.piezas > 0 && <p className="mt-2 text-xs text-amber-800">{d.canales.pasanAntiguaManana.piezas} canal(es) · {kgTxt(d.canales.pasanAntiguaManana.kg)} cumplen 8 días mañana (pasan a antiguas).</p>}
            <p className="mt-2 text-xs text-muted-foreground">
              Estaciones apagadas: {d.estaciones.apagadas.length ? d.estaciones.apagadas.map((e) => `${e.numero} ${e.equipo}`).join(', ') : 'ninguna'} de {d.estaciones.total}.
            </p>
          </Seccion>
        </div>
      )}
    </Proceso>
  );
}

/* ───────────── 5 · Control y disciplina ───────────── */

export function SeccionControl({ q }: { q: { data?: Control; isLoading: boolean; isError: boolean } }) {
  const d = q.data;
  const suben = d?.indicadores.filter((i) => i.tendencia === 'sube').length ?? 0;
  return (
    <Proceso id="control" icono={ClipboardCheck} titulo="Control y disciplina" resumen={d ? `${suben} indicador(es) subiendo esta semana · ${d.ahora.lotesSinCerrar} lotes sin cerrar · ${d.ahora.opsSinArrancar} OP sin arrancar · ${d.ahora.canalesSinCava} canales sin cava` : '…'}>
      {q.isLoading && !d ? (
        <Cargando />
      ) : q.isError || !d ? (
        <Err texto="No se pudo cargar control y disciplina." />
      ) : (
        <div className="grid gap-6 xl:grid-cols-3">
          <Seccion titulo="Correcciones y reprocesos por semana" nota="últimas 6 semanas (lunes de cada una) · la última es la actual" className="xl:col-span-2">
            <div className="scrollbar-app overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className="text-left font-medium">Indicador</th>
                    {d.semanas.map((s) => (
                      <th key={s} className="text-right font-medium">
                        {fmtDiaCorto(s)}
                      </th>
                    ))}
                    <th className="text-right font-medium">Tend.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {d.indicadores.map((i) => (
                    <tr key={i.clave} className="tabular-nums">
                      <td className="py-1.5">
                        <Link to={i.ruta} className="hover:underline">
                          {i.titulo}
                        </Link>
                      </td>
                      {d.semanas.map((s, k) => (
                        <td key={s} className={cn('py-1.5 text-right', k === d.semanas.length - 1 && 'font-semibold')}>
                          {fmtEntero(i.porSemana[s] ?? 0)}
                          {i.kgPorSemana && i.kgPorSemana[s] ? <span className="block text-[10px] text-muted-foreground">{kgTxt(i.kgPorSemana[s])}</span> : null}
                        </td>
                      ))}
                      <td className="py-1.5 text-right">
                        <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', i.tendencia === 'sube' ? 'bg-red-100 text-red-800' : i.tendencia === 'baja' ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground')}>{i.tendencia === 'sube' ? '▲ sube' : i.tendencia === 'baja' ? '▼ baja' : '= igual'}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Seccion>
          <div className="flex flex-col gap-6">
            <Seccion titulo="Ahora mismo" nota="lo que está abierto o mal ubicado">
              <div className="grid grid-cols-2 gap-2">
                <Dato etiqueta="Lotes sin cerrar canal caliente" valor={fmtEntero(d.ahora.lotesSinCerrar)} tono={d.ahora.lotesSinCerrar ? 'aviso' : undefined} />
                <Dato etiqueta="OP de otros días sin arrancar" valor={fmtEntero(d.ahora.opsSinArrancar)} tono={d.ahora.opsSinArrancar ? 'aviso' : undefined} />
                <Dato etiqueta="Canales pesadas sin cava" valor={fmtEntero(d.ahora.canalesSinCava)} tono={d.ahora.canalesSinCava ? 'aviso' : undefined} />
                <Dato etiqueta="Medias canal huérfanas" valor={fmtEntero(d.ahora.huerfanas)} tono={d.ahora.huerfanas ? 'aviso' : undefined} />
              </div>
            </Seccion>
            <Seccion titulo="Quién concentra las correcciones" nota="6 semanas · peso canal, pieles, etiquetas eliminadas, reaperturas y anulaciones">
              {d.quienes.length ? (
                <div className="flex flex-col gap-1.5">
                  {d.quienes.slice(0, 8).map((u) => (
                    <BarraRanking key={u.nombre} label={u.nombre} valor={u.n} max={Math.max(1, ...d.quienes.map((x) => x.n))} texto={fmtEntero(u.n)} sub={u.clases} tono="gris" />
                  ))}
                </div>
              ) : (
                <SinDatos texto="Sin correcciones en el período." />
              )}
            </Seccion>
          </div>
        </div>
      )}
    </Proceso>
  );
}

/* ───────────── 6 · Alertas resueltas / recurrentes ───────────── */

export function HistoriaAlertasNota({ h }: { h?: HistoriaAlertas }) {
  if (!h || (!h.resueltas.length && !h.recurrentes.length)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {h.resueltas.length > 0 && (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
          <CheckCircle2 className="size-3" /> Resueltas desde ayer: {h.resueltas.map((r) => r.titulo).join(' · ')}
        </span>
      )}
      {h.recurrentes.length > 0 && <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">Recurrentes (≥ 3 días de {h.diasConFoto} con foto): {h.recurrentes.map((r) => `${r.titulo} (${r.dias})`).join(' · ')}</span>}
    </div>
  );
}
