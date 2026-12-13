import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Barcode, ChevronLeft, ChevronRight, ClipboardList, FileText, LoaderCircle, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { VisorPdf, type DocumentoPdf } from '@/components/ui/visor-pdf';
import { cn } from '@/lib/utils';
import { fmtMin } from '@/features/dashboard/formato';
import { useAuth } from '@/features/auth/auth-context';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { buscarAnimal, useTrazabilidadAnimal, type PasoTrazabilidad, type PiezaTrazabilidad, type ResultadoBusqueda, type TrazabilidadAnimal } from './api';
import { Acciones, Avisos, BotonEscanear, Companeros, ConsultaLote, guardarReciente, leerRecientes, ListaAnimales, PosicionTexto, PrecintosParaImprimir, ProductosDesposte, ProveedorRef, SemaforoRnd } from './ConsultarAnimalExtras';
import { generarFichaAnimalPdf } from './ficha-animal-export';
import { PrecintoPreview, type DatosPrecinto } from '@/components/PrecintoPreview';

/* Consultar por número de animal → trazabilidad completa: con el código AASSTTTT del tiquete de
 * báscula en pie se reconstruye la historia del animal de la finca al cliente (camión, báscula,
 * box, caída, pieles, subproductos, canal caliente con precintos, traslados y despacho), con la
 * hora y el operario de cada paso, los pesos frente al promedio de su orden y una ficha PDF. */

const fmtKg = (n: number | null | undefined, dec = 1) => (n == null ? '—' : `${n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })} kg`);
const fmtFecha = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
};
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso));
const fmtDia = (iso: string) => new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'short', timeZone: 'America/Bogota' }).format(new Date(iso)).replace('.', '');

export function ConsultarAnimalPage() {
  const [params, setParams] = useSearchParams();
  const codigo = params.get('codigo') ?? '';
  const [texto, setTexto] = useState(codigo);
  const { data, isFetching, isError, error } = useTrazabilidadAnimal(codigo);
  const { user } = useAuth();
  const valido = texto.trim().length >= 2;
  const [lista, setLista] = useState<Extract<ResultadoBusqueda, { tipo: 'lista' }> | null>(null);
  const [errorBusqueda, setErrorBusqueda] = useState<string | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [recientes, setRecientes] = useState<string[]>(leerRecientes);
  const [lote, setLote] = useState(false);

  const ir = useCallback(
    (c: string) => {
      setTexto(c);
      setParams({ codigo: c });
      setRecientes(guardarReciente(c));
    },
    [setParams],
  );
  // Buscador 2.0: lo que escriba el usuario (código, precinto, OB28-3, OB28 T22, OB28, guía, BP) lo resuelve el servidor.
  const resolver = useCallback(
    async (q: string) => {
      setErrorBusqueda(null);
      setBuscando(true);
      try {
        const r = await buscarAnimal(q);
        if (r.tipo === 'animal') {
          setLista(null);
          ir(r.codigo);
        } else setLista(r);
      } catch (e) {
        setErrorBusqueda(mensajeError(e, 'No se pudo buscar.'));
      } finally {
        setBuscando(false);
      }
    },
    [ir],
  );
  const buscar = (e: React.FormEvent) => {
    e.preventDefault();
    if (valido) void resolver(texto.trim().toUpperCase());
  };
  useEffect(() => setTexto(codigo), [codigo]);
  // ← → recorren los compañeros de la orden.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!data || (e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft' && data.vecinos.anterior) ir(data.vecinos.anterior);
      if (e.key === 'ArrowRight' && data.vecinos.siguiente) ir(data.vecinos.siguiente);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [data, ir]);

  // Ficha PDF en el visor antes de descargar.
  const [pdf, setPdf] = useState<(DocumentoPdf & { titulo: string }) | null>(null);
  const [generando, setGenerando] = useState(false);
  const cerrarPdf = useCallback(() => {
    setPdf((p) => {
      if (p) URL.revokeObjectURL(p.url);
      return null;
    });
    setGenerando(false);
  }, []);
  useEffect(() => () => cerrarPdf(), [cerrarPdf]);
  const verFicha = async () => {
    if (!data) return;
    setGenerando(true);
    try {
      const { doc, nombre } = await generarFichaAnimalPdf(data, user?.fullName ?? '');
      setPdf({ url: URL.createObjectURL(doc.output('blob')), nombre, titulo: `Ficha de trazabilidad · ${data.codigo}` });
    } finally {
      setGenerando(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <VisorPdf documento={pdf} cargando={generando} titulo={pdf?.titulo ?? 'Generando ficha…'} onCerrar={cerrarPdf} />
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <Search className="size-6" />
        </span>
        <div>
          <p className="text-sm text-muted-foreground">Recibo de materia prima</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Consultar por número de animal</h1>
        </div>
      </header>

      <Card className="p-3 sm:p-4">
        <form onSubmit={buscar} className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-0 flex-1 basis-56 flex-col gap-1 text-xs font-medium text-muted-foreground sm:flex-none">
            <span className="inline-flex items-center gap-1">
              <Barcode className="size-3.5" /> Código del animal o precinto
            </span>
            <Input value={texto} onChange={(e) => setTexto(e.target.value.toUpperCase().slice(0, 40))} autoFocus placeholder="26500029 · 21-292I · OB28-3 · OB28 T22 · guía · BP12" aria-describedby="ayuda-codigo" className="w-full font-mono text-base tracking-wider sm:w-80" />
          </label>
          <Button type="submit" disabled={!valido || isFetching || buscando} className="h-9">
            {isFetching || buscando ? <LoaderCircle className="animate-spin" /> : <Search />}
            Buscar
          </Button>
          <BotonEscanear onLeido={(v) => { setTexto(v); void resolver(v); }} />
          <Button type="button" variant={lote ? 'default' : 'outline'} className="h-9" onClick={() => setLote((v) => !v)} title="Consultar varios códigos a la vez">
            <ClipboardList /> Por lote
          </Button>
          <p id="ayuda-codigo" className="basis-full text-xs text-muted-foreground">
            Código del tiquete de báscula en pie, precinto de la canal, <b>OB28-3</b> (posición en la orden), <b>OB28 T22</b> (turno), <b>OB28</b> o la <b>guía</b> (lista de animales), <b>BP12</b> (báscula en pie). En el celular, escanea el QR del precinto.
          </p>
          {errorBusqueda && (
            <p role="alert" className="basis-full text-sm text-destructive">
              {errorBusqueda}
            </p>
          )}
          {recientes.length > 0 && (
            <div className="flex basis-full flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">Recientes:</span>
              {recientes.map((r) => (
                <button key={r} type="button" onClick={() => ir(r)} className={cn('rounded-full border px-2 py-0.5 font-mono', r === codigo ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground')}>
                  {r}
                </button>
              ))}
            </div>
          )}
        </form>
      </Card>

      {lote && <ConsultaLote onCerrar={() => setLote(false)} />}
      {lista && <ListaAnimales titulo={lista.titulo} animales={lista.animales} onCerrar={() => setLista(null)} />}

      {isError && (
        <Card className="px-5 py-6 text-sm text-destructive" role="alert">
          {mensajeError(error, 'No se pudo consultar el animal.')}
        </Card>
      )}

      {data && (
        <>
          <Identidad t={data} onIr={ir} onFicha={() => void verFicha()} generando={generando} />
          <Avisos avisos={data.avisos} />
          <Companeros t={data} />
          {data.piezas.length > 0 && data.identidad.canalTipo && <Precintos t={data} />}
          <ProductosDesposte t={data} />
          <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(18rem,2fr)]">
            <Card className="p-4 sm:p-5">
              <h2 className="mb-4 text-sm font-semibold">Recorrido en planta</h2>
              <LineaTiempo pasos={data.pasos} />
            </Card>
            <div className="flex flex-col gap-5">
              <Resumen t={data} />
              <Card className="p-4 sm:p-5">
                <h2 className="mb-3 text-sm font-semibold">{data.piezas.length > 1 ? 'Medias canales y precintos' : 'Canal y precinto'}</h2>
                {data.piezas.length === 0 ? (
                  <p className="text-sm text-muted-foreground">La canal aún no se ha pesado en Canal Caliente; el precinto se asigna al pesarla.</p>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {data.piezas.map((p) => (
                      <Pieza key={p.pieza} p={p} />
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Identidad({ t, onIr, onFicha, generando }: { t: TrazabilidadAnimal; onIr: (c: string) => void; onFicha: () => void; generando: boolean }) {
  const i = t.identidad;
  const canal = i.canalTipo ? (i.canalTipo === 'canal_completa' ? 'Canal completa' : `Media canal ${i.conCola ? 'con cola' : 'sin cola'}`) : null;
  const chips = [i.tipo, canal, i.guia && `Guía ${i.guia}`, i.corral && `Corral ${i.corral}`, i.procedencia && `${i.procedencia}${i.proveedor ? ` · ${i.proveedor}` : ''}`].filter(Boolean) as string[];
  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-3xl font-semibold tracking-wider sm:text-4xl">{t.codigo}</p>
          {t.precinto && <p className="text-xs text-muted-foreground">Encontrado por el precinto {t.precinto}</p>}
          <p className="mt-1 text-sm text-muted-foreground">
            Animal {t.sequence} de {t.orden.animalCount} de la{' '}
            <Link to={`/recibo-materia-prima/informe-sacrificio/${t.orden.reference}`} className="font-semibold text-primary underline-offset-2 hover:underline">
              OB{t.orden.reference}
            </Link>
            {' · '}
            {fmtFecha(t.orden.date)} · {t.orden.clienteNit ? `${t.orden.clienteNit} - ` : ''}
            {t.orden.cliente}
            {i.turno != null && ` · turno ${i.turno} · gancho ${i.gancho}`}
          </p>
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {chips.map((c) => (
              <li key={c} className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
                {c}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => t.vecinos.anterior && onIr(t.vecinos.anterior)} disabled={!t.vecinos.anterior} title={t.vecinos.anterior ? `Animal ${t.sequence - 1} (${t.vecinos.anterior})` : 'Primer animal de la orden'} className="flex size-9 items-center justify-center rounded-lg text-foreground/80 hover:bg-accent disabled:cursor-default disabled:text-muted-foreground/40 disabled:hover:bg-transparent">
            <ChevronLeft className="size-5" />
          </button>
          <span className="text-xs tabular-nums text-muted-foreground">
            {t.sequence} / {t.orden.animalCount}
          </span>
          <button type="button" onClick={() => t.vecinos.siguiente && onIr(t.vecinos.siguiente)} disabled={!t.vecinos.siguiente} title={t.vecinos.siguiente ? `Animal ${t.sequence + 1} (${t.vecinos.siguiente})` : 'Último animal de la orden'} className="flex size-9 items-center justify-center rounded-lg text-foreground/80 hover:bg-accent disabled:cursor-default disabled:text-muted-foreground/40 disabled:hover:bg-transparent">
            <ChevronRight className="size-5" />
          </button>
          <Button variant="outline" size="sm" onClick={onFicha} disabled={generando} className="ml-2">
            {generando ? <LoaderCircle className="animate-spin" /> : <FileText />}
            Ficha PDF
          </Button>
        </div>
      </div>
      <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
        <span className="text-muted-foreground">Situación actual: </span>
        <span className="font-semibold">{i.situacion}</span>
      </p>
      <Acciones t={t} />
    </Card>
  );
}

function datosPrecinto(t: TrazabilidadAnimal, p: PiezaTrazabilidad): DatosPrecinto {
  const [y, m, d] = t.orden.date.split('-');
  const i = t.identidad;
  return { fechaSacrificio: `${d}/${m}/${y}`, lote: t.orden.reference, guia: t.orden.guias.join(', ') || '—', expendio: i.expendio ?? '', cliente: t.orden.cliente, tipoAnimal: i.tipo ?? '—', ref: i.turno ?? 0, turno: i.turno ?? 0, pesoKg: p.pesoKg, canalTipo: i.canalTipo!, pieza: p.pieza, codigo: p.precinto };
}

function Precintos({ t }: { t: TrazabilidadAnimal }) {
  const i = t.identidad;
  const [y, m, d] = t.orden.date.split('-');
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="text-sm font-semibold">{t.piezas.length > 1 ? 'Precintos impresos en Canal Caliente' : 'Precinto impreso en Canal Caliente'}</h2>
      <p className="mb-3 text-xs text-muted-foreground">Tal como salió de la impresora al pesar la canal; el código del QR y de las barras es el que se pistolea en cava y despacho.</p>
      <PrecintosParaImprimir datos={t.piezas.map((p) => datosPrecinto(t, p))} />
      <ul className="flex flex-col gap-3">
        {t.piezas.map((p) => {
          const datos: DatosPrecinto = {
            fechaSacrificio: `${d}/${m}/${y}`,
            lote: t.orden.reference,
            guia: t.orden.guias.join(', ') || '—',
            expendio: i.expendio ?? '',
            cliente: t.orden.cliente,
            tipoAnimal: i.tipo ?? '—',
            ref: i.turno ?? 0,
            turno: i.turno ?? 0,
            pesoKg: p.pesoKg,
            canalTipo: i.canalTipo!,
            pieza: p.pieza,
            codigo: p.precinto,
          };
          return (
            <li key={p.pieza}>
              <PrecintoPreview datos={datos} />
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function LineaTiempo({ pasos }: { pasos: PasoTrazabilidad[] }) {
  return (
    <ol className="relative ml-2 border-l border-border">
      {pasos.map((p, k) => (
        <li key={`${p.etapa}-${k}`} className="relative pb-5 pl-6 last:pb-0">
          <span
            aria-hidden
            className={cn(
              'absolute -left-[7px] top-1 size-3.5 rounded-full border-2 bg-card',
              p.estado === 'hecho' ? 'border-primary bg-primary' : p.estado === 'pendiente' ? 'border-muted-foreground/50' : 'border-dashed border-muted-foreground/60',
            )}
          />
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h3 className={cn('text-sm font-semibold', p.estado !== 'hecho' && 'text-muted-foreground')}>{p.etapa}</h3>
            {p.estado === 'hecho' && p.at ? (
              <span className="text-xs tabular-nums text-muted-foreground">
                {fmtDia(p.at)} · {fmtHora(p.at)}
                {p.operario && ` · ${p.operario}`}
              </span>
            ) : (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{p.estado === 'pendiente' ? 'Pendiente' : 'Sin registro'}</span>
            )}
          </div>
          {p.datos.length > 0 && (
            <dl className="mt-1.5 grid gap-x-4 gap-y-0.5 text-sm sm:grid-cols-[max-content_1fr]">
              {p.datos.map((d, j) => (
                <div key={j} className="contents">
                  <dt className="text-muted-foreground">{d.etiqueta}</dt>
                  <dd className={cn('min-w-0 break-words', d.etiqueta.startsWith('Precinto') && 'font-mono font-semibold')}>{d.valor}</dd>
                </div>
              ))}
            </dl>
          )}
        </li>
      ))}
    </ol>
  );
}

function Delta({ valor, referencia, unidad = 'kg' }: { valor: number | null; referencia: number | null; unidad?: string }) {
  if (valor == null || referencia == null) return null;
  const d = valor - referencia;
  const pct = referencia ? (d / referencia) * 100 : null;
  const texto = `${d >= 0 ? '+' : '−'}${Math.abs(d).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${unidad}${pct != null ? ` (${d >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)} %)` : ''}`;
  return <span className="text-xs text-muted-foreground">{texto} vs. la orden</span>;
}

function Resumen({ t }: { t: TrazabilidadAnimal }) {
  const r = t.resumen;
  const filas: { etiqueta: string; valor: React.ReactNode; delta?: React.ReactNode; destacado?: boolean }[] = [
    { etiqueta: 'Peso en pie', valor: fmtKg(r.pepKg, 2), delta: <><Delta valor={r.pepKg} referencia={r.orden.pepProm} /> <PosicionTexto p={t.ranking.pepKg} /></> },
    { etiqueta: 'Peso en caliente', valor: fmtKg(r.pecKg), delta: <Delta valor={r.pecKg} referencia={r.orden.pecProm} />, destacado: true },
    { etiqueta: 'Rendimiento', valor: <SemaforoRnd v={r.rendimiento} ref={r.orden.rendimiento} />, delta: <>{r.rendimiento != null && r.orden.rendimiento != null && <span className="text-xs text-muted-foreground">{`${r.rendimiento - r.orden.rendimiento >= 0 ? '+' : '−'}${Math.abs(r.rendimiento - r.orden.rendimiento).toFixed(1)} pts vs. la orden`}</span>} <PosicionTexto p={t.ranking.rendimiento} /></> },
    { etiqueta: 'Piel', valor: fmtKg(r.pielKg), delta: <><Delta valor={r.pielKg} referencia={r.orden.pielProm} /> <PosicionTexto p={t.ranking.pielKg} /></> },
    { etiqueta: 'Peso en frío', valor: r.pecfKg == null ? 'Sin pesar' : fmtKg(r.pecfKg), delta: r.mermaFrioKg != null ? <span className="text-xs text-muted-foreground">merma {fmtKg(r.mermaFrioKg)}</span> : null },
  ];
  const tiempos = [
    ['Báscula → box', r.tiempos.basculaABoxMin],
    ['Box → piel', r.tiempos.boxAPielMin],
    ['Box → canal pesada', r.tiempos.boxACanalMin],
  ] as const;
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="mb-3 text-sm font-semibold">
        Pesos <span className="font-normal text-muted-foreground">· frente al promedio de la OB{t.orden.reference} ({r.orden.animalesPesados} pesados)</span>
      </h2>
      <dl className="divide-y divide-border">
        {filas.map((f) => (
          <div key={f.etiqueta} className="flex items-baseline justify-between gap-3 py-1.5">
            <dt className="text-sm text-muted-foreground">{f.etiqueta}</dt>
            <dd className="text-right">
              <span className={cn('tabular-nums', f.destacado ? 'text-lg font-semibold' : 'text-sm font-medium')}>{f.valor}</span>
              {f.delta && <span className="block">{f.delta}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-3">
        <ProveedorRef t={t} />
      </div>
      <h2 className="mb-2 mt-4 text-sm font-semibold">Tiempos</h2>
      <dl className="grid grid-cols-3 gap-2">
        {tiempos.map(([et, m]) => (
          <div key={et} className="rounded-lg bg-muted/50 px-3 py-2">
            <dt className="text-xs text-muted-foreground">{et}</dt>
            <dd className="text-sm font-semibold tabular-nums">{fmtMin(m)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function Pieza({ p }: { p: PiezaTrazabilidad }) {
  return (
    <li className="rounded-lg border border-border p-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-mono text-lg font-semibold tracking-wide">{p.precinto}</span>
        <span className="text-sm font-semibold tabular-nums">{fmtKg(p.pesoKg)}</span>
      </div>
      <p className="text-sm">{p.nombre}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        {p.pesadaAt && `${fmtDia(p.pesadaAt)} · ${fmtHora(p.pesadaAt)}`}
        {p.operario && ` · ${p.operario}`}
      </p>
      <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-0.5 text-xs">
        {p.cava && (
          <>
            <dt className="text-muted-foreground">Cava</dt>
            <dd>{p.cava}</dd>
          </>
        )}
        {p.destino && (
          <>
            <dt className="text-muted-foreground">Destino</dt>
            <dd>{p.destino}</dd>
          </>
        )}
        {p.dueno && (
          <>
            <dt className="text-muted-foreground">Dueño actual</dt>
            <dd>{p.dueno}</dd>
          </>
        )}
        {p.observaciones && (
          <>
            <dt className="text-muted-foreground">Observación</dt>
            <dd>{p.observaciones}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Salida</dt>
        <dd className={cn(!p.salida && 'text-muted-foreground')}>{p.salida ? `${p.salida.numero} · ${p.salida.cliente}${p.salida.kg != null ? ` · ${fmtKg(p.salida.kg)}` : ''}` : 'Sin despachar'}</dd>
      </dl>
    </li>
  );
}
