import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Copy, LoaderCircle, Minus, Monitor, Plus, Save, Search, ShieldCheck, UserRound, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { navGroups, type NavGroup, type NavItem } from '@/components/layout/nav-config';
import { useAuth } from '@/features/auth/auth-context';
import { ACCIONES_MODULO, accionDenegada, type Accion } from '@/lib/permisos';
import { ACCIONES_OPERATIVAS, GRUPOS_OPERATIVOS } from '@/lib/modulos-operativos';
import { ROL_LABEL } from '@/lib/roles';
import { cn } from '@/lib/utils';
import { useGuardarPermisos, useUsuariosPermisos, type UsuarioPermisos } from './api';

/* Configuración → Permisos ("Asignar módulos" de FrigoAPP): qué módulos ve cada usuario y qué
 * acciones puede hacer en cada uno, sin importar su rol. Dos secciones: Operativos (SIGPRO
 * Operativo: básculas, sacrificio, canal caliente, etiquetado, despachos) y Administrativos
 * (SIGPRO Web). Sin módulos operativos no puede ingresar al Operativo; sin administrativos no
 * ingresa al web. El diseño es el árbol de PLANTA: marcar el módulo da todas sus acciones y con
 * + se le quitan acciones puntuales. */

const MODULO_PERMISOS = '/configuracion/permisos';

interface Seccion {
  clave: 'operativos' | 'administrativos';
  titulo: string;
  descripcion: string;
  icono: React.ComponentType<{ className?: string }>;
  grupos: NavGroup[];
  acciones: Record<string, { accion: Accion; label: string }[]>;
}

/* Las claves de PLANTA escritorio que un usuario ya tenga en `modulos` no se tocan: solo se
 * agregan o quitan las que se marcan aquí. */
const SECCIONES: Seccion[] = [
  { clave: 'operativos', titulo: 'Operativos', descripcion: 'SIGPRO Operativo · estaciones de planta', icono: Wrench, grupos: GRUPOS_OPERATIVOS, acciones: ACCIONES_OPERATIVAS },
  { clave: 'administrativos', titulo: 'Administrativos', descripcion: 'SIGPRO Web · este sistema', icono: Monitor, grupos: navGroups, acciones: ACCIONES_MODULO },
];
const RUTAS_OPER = new Set(GRUPOS_OPERATIVOS.flatMap((g) => g.items.map((i) => i.to)));
const RUTAS_ADMIN = new Set(navGroups.flatMap((g) => g.items.map((i) => i.to)));
const clavesDe = (s: Seccion) => [...s.grupos.map((g) => `${s.clave}:${g.title}`), ...s.grupos.flatMap((g) => g.items.filter((i) => s.acciones[i.to]).map((i) => i.to))];
const todasLasClaves = SECCIONES.flatMap(clavesDe);

function resumen(u: UsuarioPermisos) {
  if (u.accesoTotal) return { texto: 'Acceso total', clase: 'bg-emerald-100 text-emerald-800' };
  const rutas = u.modulos.filter((m) => !m.startsWith('-'));
  const oper = rutas.filter((m) => RUTAS_OPER.has(m)).length;
  const admin = rutas.filter((m) => RUTAS_ADMIN.has(m)).length;
  if (!oper && !admin) return { texto: 'Sin módulos', clase: 'bg-muted text-muted-foreground' };
  return { texto: `${oper} oper. · ${admin} admin.`, clase: 'bg-sky-100 text-sky-900' };
}

export function PermisosPage() {
  const { user, refreshUser } = useAuth();
  const usuarios = useUsuariosPermisos();
  const guardar = useGuardarPermisos();
  const [busqueda, setBusqueda] = useState('');
  const [params, setParams] = useSearchParams();
  const [seleccionId, setSeleccionId] = useState<string | null>(params.get('usuario'));
  const [accesoTotal, setAccesoTotal] = useState(false);
  const [autorizador, setAutorizador] = useState(false);
  const [modulos, setModulos] = useState<Set<string>>(new Set());
  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set(SECCIONES.flatMap((s) => s.grupos.map((g) => `${s.clave}:${g.title}`))));
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [copiarDeId, setCopiarDeId] = useState('');
  const [copiarAutorizador, setCopiarAutorizador] = useState(false);

  const lista = usuarios.data ?? [];
  const seleccionado = lista.find((u) => u.id === seleccionId) ?? null;
  const q = busqueda.trim().toLowerCase();
  const filtrados = useMemo(() => lista.filter((u) => !q || u.fullName.toLowerCase().includes(q) || (u.documentId ?? '').includes(q)), [lista, q]);

  useEffect(() => {
    if (!seleccionado) return;
    setAccesoTotal(seleccionado.accesoTotal);
    setAutorizador(seleccionado.autorizador);
    setModulos(new Set(seleccionado.modulos));
    setAviso(null);
    setCopiarDeId('');
    setCopiarAutorizador(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seleccionado?.id]);

  const copiarDe = lista.find((u) => u.id === copiarDeId) ?? null;
  /** Pone en pantalla los permisos de otro usuario (módulos, acciones y acceso total); se revisan y se guardan con "Guardar permisos". */
  function copiarPermisos() {
    if (!seleccionado || !copiarDe) return;
    setAccesoTotal(copiarDe.accesoTotal);
    setModulos(new Set(copiarDe.modulos));
    if (copiarAutorizador) setAutorizador(copiarDe.autorizador);
    const r = resumen(copiarDe);
    setAviso({ ok: true, texto: `Se copiaron los permisos de ${copiarDe.fullName} (${r.texto}${copiarAutorizador ? `${copiarDe.autorizador ? ' · autorizador' : ' · sin autorizador'}` : ''}). Revisa y pulsa "Guardar permisos" para aplicarlos a ${seleccionado.fullName}.` });
  }

  const cambios = !!seleccionado && (accesoTotal !== seleccionado.accesoTotal || autorizador !== seleccionado.autorizador || modulos.size !== seleccionado.modulos.length || seleccionado.modulos.some((m) => !modulos.has(m)));

  const alternarAbierto = (clave: string) =>
    setAbiertos((prev) => {
      const s = new Set(prev);
      if (s.has(clave)) s.delete(clave);
      else s.add(clave);
      return s;
    });

  const elegir = (id: string) => {
    setSeleccionId(id);
    setParams({ usuario: id }, { replace: true });
  };

  async function onGuardar() {
    if (!seleccionado) return;
    setAviso(null);
    try {
      await guardar.mutateAsync({ id: seleccionado.id, accesoTotal, modulos: [...modulos], autorizador });
      const rutas = [...modulos].filter((m) => !m.startsWith('-'));
      const oper = rutas.some((m) => RUTAS_OPER.has(m));
      const admin = rutas.some((m) => RUTAS_ADMIN.has(m));
      const nota = accesoTotal ? '' : !oper && !admin ? ' Sin módulos no podrá ingresar a ningún sistema.' : !oper ? ' No podrá ingresar al Operativo.' : !admin ? ' No podrá ingresar al web.' : '';
      setAviso({ ok: true, texto: `Permisos de ${seleccionado.fullName} guardados.${nota}` });
      if (seleccionado.id === user?.id) await refreshUser();
    } catch (error) {
      const msg = (error as { response?: { data?: { message?: string | string[] } } }).response?.data?.message;
      setAviso({ ok: false, texto: (Array.isArray(msg) ? msg.join(' ') : msg) || 'No se pudieron guardar los permisos.' });
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <ShieldCheck className="size-6" />
        </span>
        <div>
          <p className="text-sm text-muted-foreground">Configuración · 09</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Permisos · asignar módulos</h1>
        </div>
      </header>

      {usuarios.isError ? (
        <Card className="p-6 text-sm text-destructive">No se pudo cargar la lista de usuarios.</Card>
      ) : (
        <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]">
          <Card className="flex max-h-[24rem] flex-col overflow-hidden lg:max-h-[calc(100dvh-12rem)]">
            <div className="border-b border-border p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input className="h-9 pl-8" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por cédula o nombre…" aria-label="Buscar usuario" />
              </div>
            </div>
            <ul className="scrollbar-app min-h-0 flex-1 divide-y divide-border overflow-auto">
              {usuarios.isLoading ? (
                <li className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" /> Cargando…
                </li>
              ) : filtrados.length === 0 ? (
                <li className="p-6 text-center text-sm text-muted-foreground">Ningún usuario coincide.</li>
              ) : (
                filtrados.map((u) => {
                  const r = resumen(u);
                  return (
                    <li key={u.id}>
                      <button type="button" onClick={() => elegir(u.id)} className={cn('flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/50', u.id === seleccionId && 'bg-muted')}>
                        <UserRound className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium leading-snug">
                            {u.fullName}
                            {u.id === user?.id && <span className="text-muted-foreground"> (tú)</span>}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            C.C. {u.documentId ?? '—'} · {ROL_LABEL[u.role] ?? u.role}
                            {!u.active && ' · Inactivo'}
                          </span>
                          <span className={cn('mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold sm:hidden', r.clase)}>{r.texto}</span>
                        </span>
                        <span className={cn('hidden shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold sm:inline-block', r.clase)}>{r.texto}</span>
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </Card>

          {!seleccionado ? (
            <Card className="flex min-h-60 items-center justify-center p-8 text-center text-sm text-muted-foreground">Selecciona un usuario para ver y cambiar sus módulos.</Card>
          ) : (
            <Card className="min-w-0 space-y-5 p-3 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">{seleccionado.fullName}</h2>
                  <p className="text-sm text-muted-foreground">
                    C.C. {seleccionado.documentId ?? '—'} · {ROL_LABEL[seleccionado.role] ?? seleccionado.role}
                  </p>
                </div>
                <Button onClick={onGuardar} disabled={!cambios || guardar.isPending}>
                  {guardar.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
                  Guardar permisos
                </Button>
              </div>

              {aviso && <p className={cn('rounded-md border px-3 py-2 text-sm font-medium', aviso.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700')}>{aviso.texto}</p>}

              <div className="flex flex-wrap items-end gap-2 rounded-md border border-sky-200 bg-sky-50/60 p-3">
                <label className="flex min-w-0 flex-1 basis-64 flex-col gap-1 text-xs font-medium text-muted-foreground" htmlFor="copiar-permisos">
                  <span className="inline-flex items-center gap-1 text-sm font-semibold text-foreground">
                    <Copy className="size-4" /> Copiar permisos de otro usuario
                  </span>
                  <Combobox
                    id="copiar-permisos"
                    value={copiarDeId}
                    onChange={setCopiarDeId}
                    options={lista.filter((u) => u.id !== seleccionado.id).map((u) => ({ value: u.id, label: `${u.fullName} · C.C. ${u.documentId ?? '—'} · ${resumen(u).texto}${u.active ? '' : ' · inactivo'}` }))}
                    placeholder="Escribe el nombre o la cédula"
                    emptyText="Ningún usuario coincide"
                  />
                </label>
                <label className="flex h-9 cursor-pointer items-center gap-1.5 text-xs" title="El autorizador firma con su PIN acciones sensibles; por defecto no se copia">
                  <input type="checkbox" className="size-4 accent-amber-600" checked={copiarAutorizador} onChange={(e) => setCopiarAutorizador(e.target.checked)} />
                  También autorizador
                </label>
                <Button type="button" variant="outline" className="h-9" onClick={copiarPermisos} disabled={!copiarDe}>
                  <Copy className="size-4" /> Copiar
                </Button>
                <p className="basis-full text-xs text-muted-foreground">Reemplaza los módulos y acciones marcados aquí por los de esa persona. No se guarda hasta que pulses <b>Guardar permisos</b>.</p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-muted/30 p-3">
                  <input type="checkbox" className="mt-0.5 size-5 accent-emerald-600" checked={accesoTotal} onChange={(e) => setAccesoTotal(e.target.checked)} />
                  <span>
                    <span className="block text-sm font-semibold">Acceso total</span>
                    <span className="block text-xs text-muted-foreground">Ve todos los módulos, operativos y administrativos, incluidos los que se agreguen en el futuro.</span>
                  </span>
                </label>
                <label className="flex cursor-pointer items-start gap-3 rounded-md border border-amber-200 bg-amber-50/60 p-3">
                  <input type="checkbox" className="mt-0.5 size-5 accent-amber-600" checked={autorizador} onChange={(e) => setAutorizador(e.target.checked)} />
                  <span>
                    <span className="block text-sm font-semibold">Autorizador de operaciones</span>
                    <span className="block text-xs text-muted-foreground">Autoriza acciones sensibles (cerrar órdenes, deshacer, eliminar) con su cédula y PIN, sin importar su rol.</span>
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  Marca el módulo para que lo vea; despliega <b>+</b> para quitarle acciones puntuales (editar, eliminar, cerrar…).
                </p>
                <div className="flex gap-1">
                  <Button variant="outline" size="sm" onClick={() => setAbiertos(new Set(todasLasClaves))}>
                    Expandir todo
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setAbiertos(new Set())}>
                    Contraer todo
                  </Button>
                </div>
              </div>

              <div className={cn('grid min-w-0 gap-4 xl:grid-cols-2', accesoTotal && 'pointer-events-none opacity-60')}>
                {SECCIONES.map((s) => (
                  <div key={s.clave} className="min-w-0">
                    <SeccionPermisos seccion={s} modulos={modulos} accesoTotal={accesoTotal} abiertos={abiertos} onAlternarAbierto={alternarAbierto} onCambiar={setModulos} avisoPropio={seleccionado.id === user?.id} />
                  </div>
                ))}
              </div>

              {!cambios && (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Check className="size-3.5" /> Sin cambios pendientes.
                </p>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

type Estado = 'si' | 'no' | 'parcial';

/** Casilla con estado intermedio (algunos hijos marcados), como en un árbol de permisos clásico. */
function Casilla({ estado, onChange, label }: { estado: Estado; onChange: () => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = estado === 'parcial';
  }, [estado]);
  return <input ref={ref} type="checkbox" aria-label={label} className="size-4 shrink-0 cursor-pointer accent-emerald-600" checked={estado === 'si'} onChange={onChange} />;
}

/** Cuadrito +/− para desplegar o recoger una rama (o un hueco del mismo ancho si no tiene hijos). */
function Expansor({ abierto, onClick, visible = true }: { abierto: boolean; onClick: () => void; visible?: boolean }) {
  if (!visible) return <span className="size-3.5 shrink-0" />;
  return (
    <button type="button" onClick={onClick} aria-label={abierto ? 'Recoger' : 'Desplegar'} className="grid size-3.5 shrink-0 place-items-center rounded-[2px] border border-slate-400 bg-card text-slate-600 hover:border-primary hover:text-primary">
      {abierto ? <Minus className="size-2.5" strokeWidth={3} /> : <Plus className="size-2.5" strokeWidth={3} />}
    </button>
  );
}

const conector = 'relative before:absolute before:-left-3 before:top-1/2 before:w-2.5 before:border-t before:border-dotted before:border-slate-400';
const rama = 'ml-[6px] border-l border-dotted border-slate-400 pl-3';

function SeccionPermisos({ seccion, modulos, accesoTotal, abiertos, onAlternarAbierto, onCambiar, avisoPropio }: { seccion: Seccion; modulos: Set<string>; accesoTotal: boolean; abiertos: Set<string>; onAlternarAbierto: (clave: string) => void; onCambiar: (s: Set<string>) => void; avisoPropio: boolean }) {
  const acciones = (ruta: string) => seccion.acciones[ruta] ?? [];
  const accionActiva = (ruta: string, a: Accion) => accesoTotal || (modulos.has(ruta) && !modulos.has(accionDenegada(ruta, a)));

  function estadoModulo(ruta: string): Estado {
    if (accesoTotal) return 'si';
    if (!modulos.has(ruta)) return 'no';
    return acciones(ruta).some((a) => modulos.has(accionDenegada(ruta, a.accion))) ? 'parcial' : 'si';
  }
  function estadoGrupo(items: NavItem[]): Estado {
    const estados = items.map((i) => estadoModulo(i.to));
    if (estados.every((e) => e === 'si')) return 'si';
    if (estados.every((e) => e === 'no')) return 'no';
    return 'parcial';
  }
  const quitarDenegadas = (s: Set<string>, ruta: string) => acciones(ruta).forEach((a) => s.delete(accionDenegada(ruta, a.accion)));
  function fijarModulo(s: Set<string>, ruta: string, dar: boolean) {
    quitarDenegadas(s, ruta);
    if (dar) s.add(ruta);
    else s.delete(ruta);
  }
  function alternarModulo(ruta: string) {
    const s = new Set(modulos);
    fijarModulo(s, ruta, estadoModulo(ruta) !== 'si');
    onCambiar(s);
  }
  function alternarGrupo(items: NavItem[]) {
    const s = new Set(modulos);
    const dar = estadoGrupo(items) !== 'si';
    items.forEach((i) => fijarModulo(s, i.to, dar));
    onCambiar(s);
  }
  function alternarTodo() {
    const items = seccion.grupos.flatMap((g) => g.items);
    const s = new Set(modulos);
    const dar = estadoGrupo(items) !== 'si';
    items.forEach((i) => fijarModulo(s, i.to, dar));
    onCambiar(s);
  }
  function alternarAccion(ruta: string, accion: Accion) {
    const s = new Set(modulos);
    if (!s.has(ruta)) {
      s.add(ruta);
      acciones(ruta).forEach((a) => a.accion !== accion && s.add(accionDenegada(ruta, a.accion)));
    } else {
      const clave = accionDenegada(ruta, accion);
      if (s.has(clave)) s.delete(clave);
      else s.add(clave);
    }
    onCambiar(s);
  }

  const todos = seccion.grupos.flatMap((g) => g.items);
  const marcadosTotal = todos.filter((i) => estadoModulo(i.to) !== 'no').length;
  const IconoSeccion = seccion.icono;

  return (
    <div className="min-w-0 rounded-md border border-border bg-background text-sm">
      <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-3 py-2">
        <Casilla estado={estadoGrupo(todos)} onChange={alternarTodo} label={`Todos los módulos ${seccion.titulo.toLowerCase()}`} />
        <IconoSeccion className="size-4 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-semibold sm:flex-none">{seccion.titulo}</span>
        <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground sm:block">{seccion.descripcion}</span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {marcadosTotal}/{todos.length}
        </span>
      </div>
      <div className="p-3">
        {seccion.grupos.map((g) => {
          const claveGrupo = `${seccion.clave}:${g.title}`;
          const grupoAbierto = abiertos.has(claveGrupo);
          const marcados = g.items.filter((i) => estadoModulo(i.to) !== 'no').length;
          return (
            <div key={claveGrupo} className="mb-2">
              <div className="flex items-center gap-1.5 py-0.5">
                <Expansor abierto={grupoAbierto} onClick={() => onAlternarAbierto(claveGrupo)} />
                <Casilla estado={estadoGrupo(g.items)} onChange={() => alternarGrupo(g.items)} label={g.title} />
                <button type="button" onClick={() => onAlternarAbierto(claveGrupo)} className="flex-1 text-left font-semibold">
                  {g.title}
                </button>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {marcados}/{g.items.length}
                </span>
              </div>
              {grupoAbierto && (
                <ul className={rama}>
                  {g.items.map((item) => {
                    const lista = acciones(item.to);
                    const abierto = abiertos.has(item.to);
                    const Icon = item.icon;
                    return (
                      <li key={item.to}>
                        <div className={cn('flex items-center gap-1.5 py-0.5', conector)}>
                          <Expansor abierto={abierto} visible={lista.length > 0} onClick={() => onAlternarAbierto(item.to)} />
                          <Casilla estado={estadoModulo(item.to)} onChange={() => alternarModulo(item.to)} label={item.label} />
                          <Icon className="size-4 shrink-0 text-muted-foreground" />
                          <button type="button" onClick={() => (lista.length ? onAlternarAbierto(item.to) : alternarModulo(item.to))} className="flex-1 text-left">
                            {item.codigo ? <span className="mr-1 text-xs tabular-nums text-muted-foreground">{item.codigo}</span> : null}
                            {item.label}
                            {item.disponible === false && <span className="ml-1 text-[10px] text-muted-foreground">(pronto)</span>}
                          </button>
                          {item.to === MODULO_PERMISOS && avisoPropio && <span className="text-[10px] font-medium text-amber-700">no te lo quites</span>}
                        </div>
                        {abierto && lista.length > 0 && (
                          <ul className={cn(rama, 'ml-[13px]')}>
                            {lista.map((a) => (
                              <li key={a.accion} className={conector}>
                                <label className="flex cursor-pointer items-center gap-1.5 py-0.5 text-[13px]">
                                  <span className="size-3.5 shrink-0" />
                                  <Casilla estado={accionActiva(item.to, a.accion) ? 'si' : 'no'} onChange={() => alternarAccion(item.to, a.accion)} label={`${item.label}: ${a.label}`} />
                                  <span>{a.label}</span>
                                </label>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
