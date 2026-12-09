import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound, LoaderCircle, Plus, Puzzle, RefreshCw, Search, SquarePen, UserCog, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { ROL_LABEL, ROLES, type Rol } from '@/lib/roles';
import { MODULOS_OPERATIVOS } from '@/lib/modulos-operativos';
import { navGroups } from '@/components/layout/nav-config';
import { useAuth } from '@/features/auth/auth-context';
import { fmtEntero } from '@/features/dashboard/formato';
import { mensajeError } from '@/features/ordenes-beneficio/api';
import { bloqueado, botonIcono, Campo } from '@/features/ordenes-beneficio/campos';
import { useGuardarUsuario, useUsuarios, type Usuario } from './api';

/* Configuración → 09. Usuarios: la "Lista de usuarios" de FrigoAPP (C.C., usuario, perfil,
 * estado) con buscador, los módulos que tiene cada uno (operativos / administrativos) y el acceso
 * a Permisos. Registrar y Editar información van en un modal con los campos que usa SIGPRO:
 * perfil (rol), cédula, nombre, PIN y estado; el cambio de PIN va dentro de Editar. */

const MODULOS_ADMIN = new Set(navGroups.flatMap((g) => g.items.map((i) => i.to)));
const MODULOS_OPER = new Set<string>(MODULOS_OPERATIVOS);
const fmtHora = (iso: string | null) => (iso ? new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' }).format(new Date(iso)) : 'Nunca');

/** Resumen de permisos: acceso total o cuántos módulos operativos y administrativos tiene. */
function accesos(u: Usuario) {
  if (u.accesoTotal) return { oper: null, admin: null };
  const rutas = u.modulos.filter((m) => !m.startsWith('-'));
  return { oper: rutas.filter((m) => MODULOS_OPER.has(m)).length, admin: rutas.filter((m) => MODULOS_ADMIN.has(m)).length };
}

export function UsuariosPage() {
  const { user: yo } = useAuth();
  const { data, isLoading, isFetching, isError, refetch } = useUsuarios();
  const [busqueda, setBusqueda] = useState('');
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<Usuario | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const q = busqueda.trim().toLowerCase();
  const filtrados = useMemo(() => (data ?? []).filter((u) => !q || u.fullName.toLowerCase().includes(q) || (u.documentId ?? '').includes(q) || ROL_LABEL[u.role]?.toLowerCase().includes(q)), [data, q]);

  return (
    <div className="flex flex-col gap-5">
      <UsuarioDialog abierto={creando} onCerrar={() => setCreando(false)} onHecho={setAviso} />
      <UsuarioDialog abierto={!!editando} usuario={editando} esYo={editando?.id === yo?.id} onCerrar={() => setEditando(null)} onHecho={setAviso} />
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
          <UserCog className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">Configuración · 09</p>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Usuarios</h1>
        </div>
        <button type="button" title="Actualizar" onClick={() => void refetch()} className={botonIcono}>
          <RefreshCw className={cn('size-6', isFetching && 'animate-spin')} />
        </button>
        <Button type="button" onClick={() => setCreando(true)} className="h-9 w-full sm:w-auto">
          <Plus /> Registrar usuario
        </Button>
      </header>

      <Card className="p-3 sm:p-4">
        <label className="relative block w-full sm:w-[28rem]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por cédula, nombre o perfil…" aria-label="Buscar usuario" className="pl-8" />
          {busqueda && (
            <button type="button" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent">
              <X className="size-4" />
            </button>
          )}
        </label>
      </Card>

      {aviso && (
        <Card className="flex items-center gap-3 border-primary/30 bg-primary/5 px-4 py-2 text-sm">
          <p className="flex-1">{aviso}</p>
          <button type="button" onClick={() => setAviso(null)} aria-label="Cerrar aviso" className={cn(botonIcono, 'size-8')}>
            <X className="size-4" />
          </button>
        </Card>
      )}

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <LoaderCircle className="size-6 animate-spin" />
          </div>
        ) : isError ? (
          <p className="px-5 py-6 text-sm text-destructive">No se pudo cargar la lista de usuarios.</p>
        ) : filtrados.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">{q ? `Ningún usuario coincide con "${busqueda}".` : 'No hay usuarios registrados.'}</p>
        ) : (
          <div className="scrollbar-app overflow-x-auto">
            <table className="tabla-acciones w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                  <th>No.</th>
                  <th>C.C. / NIT</th>
                  <th>Usuario</th>
                  <th>Perfil</th>
                  <th>Módulos</th>
                  <th>Estado</th>
                  <th>Último ingreso</th>
                  <th className="w-24" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtrados.map((u, k) => {
                  const a = accesos(u);
                  return (
                    <tr key={u.id} className={cn('tabular-nums hover:bg-accent/60 [&>td]:whitespace-nowrap [&>td]:px-3 [&>td]:py-1.5', !u.active && 'text-muted-foreground')}>
                      <td className="text-muted-foreground">{String(k + 1).padStart(2, '0')}</td>
                      <td className="font-mono">{u.documentId ?? '—'}</td>
                      <td className="font-medium">
                        {u.fullName}
                        {u.id === yo?.id && <span className="ml-1 text-xs text-muted-foreground">(tú)</span>}
                      </td>
                      <td>
                        {ROL_LABEL[u.role] ?? u.role}
                        {u.autorizador && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">Autorizador</span>}
                      </td>
                      <td>
                        <Link to={`/configuracion/permisos?usuario=${u.id}`} className="inline-flex items-center gap-1.5 text-primary underline-offset-2 hover:underline" title="Asignar módulos">
                          <Puzzle className="size-4" />
                          {u.accesoTotal ? 'Acceso total' : a.oper! + a.admin! === 0 ? 'Sin módulos' : `${fmtEntero(a.oper!)} operativos · ${fmtEntero(a.admin!)} administrativos`}
                        </Link>
                      </td>
                      <td>
                        <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', u.active ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground')}>{u.active ? 'Activo' : 'Inactivo'}</span>
                      </td>
                      <td className="text-xs text-muted-foreground">{fmtHora(u.lastLogin)}</td>
                      <td>
                        <button type="button" title="Editar información (y PIN)" aria-label={`Editar ${u.fullName}`} onClick={() => setEditando(u)} className={cn(botonIcono, 'size-9')}>
                          <SquarePen className="size-5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr className="[&>td]:px-3 [&>td]:py-2">
                  <td colSpan={8}>
                    {fmtEntero(filtrados.length)} {filtrados.length === 1 ? 'usuario' : 'usuarios'}
                    {q && data ? ` de ${fmtEntero(data.length)}` : ''} · {fmtEntero(filtrados.filter((u) => u.active).length)} activos
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

/** Registrar (sin `usuario`) o editar información (con `usuario`): perfil, cédula, nombre, PIN y estado. */
function UsuarioDialog({ abierto, usuario, esYo, onCerrar, onHecho }: { abierto: boolean; usuario?: Usuario | null; esYo?: boolean; onCerrar: () => void; onHecho: (m: string) => void }) {
  const guardar = useGuardarUsuario();
  const [role, setRole] = useState<Rol>('operario');
  const [documentId, setDocumentId] = useState('');
  const [fullName, setFullName] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [cambiarPin, setCambiarPin] = useState(false);
  const [active, setActive] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    setRole(usuario?.role ?? 'operario');
    setDocumentId(usuario?.documentId ?? '');
    setFullName(usuario?.fullName ?? '');
    setPin('');
    setPin2('');
    setCambiarPin(!usuario);
    setActive(usuario?.active ?? true);
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !guardar.isPending && onCerrar();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  if (!abierto) return null;
  const editando = !!usuario;
  const nombre = fullName.trim().replace(/\s+/g, ' ').toUpperCase();
  const cedulaOk = /^\d{5,15}$/.test(documentId);
  const pinOk = /^\d{4,12}$/.test(pin) && pin === pin2;
  const cambios = !editando || nombre !== usuario.fullName || documentId !== usuario.documentId || role !== usuario.role || active !== usuario.active || (cambiarPin && pin.length > 0);
  const puedeGuardar = nombre.length >= 3 && cedulaOk && (cambiarPin ? pinOk : true) && cambios && !guardar.isPending;

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGuardar) return;
    setError(null);
    try {
      if (editando) {
        const r = await guardar.mutateAsync({ id: usuario.id, ...(nombre !== usuario.fullName ? { fullName: nombre } : {}), ...(documentId !== usuario.documentId ? { documentId } : {}), ...(role !== usuario.role ? { role } : {}), ...(active !== usuario.active ? { active } : {}), ...(cambiarPin && pin ? { pin } : {}) });
        onHecho(`Usuario ${r.fullName} actualizado${cambiarPin && pin ? ' · PIN cambiado' : ''}.`);
      } else {
        const r = await guardar.mutateAsync({ fullName: nombre, documentId, role, pin, active });
        onHecho(`Usuario ${r.fullName} registrado. Asígnale sus módulos en Permisos para que pueda ingresar.`);
      }
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, editando ? 'No se pudo actualizar el usuario.' : 'No se pudo registrar el usuario.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && !guardar.isPending && onCerrar()}>
      <form onSubmit={enviar} role="dialog" aria-modal aria-labelledby="usuario-dialog-titulo" className="scrollbar-app max-h-full w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-xl sm:p-5">
        <div className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">{editando ? <SquarePen className="size-5" /> : <Plus className="size-5" />}</span>
          <div className="min-w-0 flex-1">
            <h2 id="usuario-dialog-titulo" className="text-base font-semibold">
              {editando ? `Editar información · ${usuario.fullName}` : 'Registrar usuario'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{editando ? 'Perfil, cédula, nombre y estado; el PIN solo si lo vas a cambiar. Los módulos se asignan en Permisos.' : 'Ingresa con su cédula y PIN. Después de registrarlo, asígnale los módulos en Permisos: sin módulos no puede ingresar.'}</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={cn(botonIcono, 'size-8')} disabled={guardar.isPending}>
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Perfil" htmlFor="us-rol">
            <Select id="us-rol" value={role} onChange={(e) => setRole(e.target.value as Rol)} disabled={esYo}>
              {ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo etiqueta="C.C. / NIT" htmlFor="us-cedula">
            <Input id="us-cedula" inputMode="numeric" value={documentId} onChange={(e) => setDocumentId(e.target.value.replace(/\D/g, '').slice(0, 15))} placeholder="Ej: 1043028682" className="font-mono" autoComplete="off" aria-invalid={documentId.length > 0 && !cedulaOk} />
          </Campo>
          <Campo etiqueta="Usuario (nombre y apellidos)" htmlFor="us-nombre" className="sm:col-span-2">
            <Input id="us-nombre" value={fullName} onChange={(e) => setFullName(e.target.value.toUpperCase())} placeholder="NOMBRE Y APELLIDOS" autoComplete="off" />
          </Campo>
          {editando && (
            <label className="flex cursor-pointer items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" className="size-4 accent-primary" checked={cambiarPin} onChange={(e) => setCambiarPin(e.target.checked)} />
              <KeyRound className="size-4 text-muted-foreground" /> Cambiar el PIN
            </label>
          )}
          {cambiarPin && (
            <>
              <Campo etiqueta={editando ? 'PIN nuevo' : 'PIN (clave numérica)'} htmlFor="us-pin">
                <Input id="us-pin" type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))} placeholder="4 a 12 dígitos" className="font-mono tracking-widest" autoComplete="new-password" />
              </Campo>
              <Campo etiqueta="Repite el PIN" htmlFor="us-pin2">
                <Input id="us-pin2" type="password" inputMode="numeric" value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 12))} className="font-mono tracking-widest" autoComplete="new-password" aria-invalid={pin2.length > 0 && pin2 !== pin} />
              </Campo>
            </>
          )}
          <Campo etiqueta="Estado" htmlFor="us-estado" className="sm:col-span-2">
            {esYo ? (
              <Input id="us-estado" readOnly tabIndex={-1} value="Activo · es tu propio usuario" className={bloqueado} />
            ) : (
              <Select id="us-estado" value={active ? 'activo' : 'inactivo'} onChange={(e) => setActive(e.target.value === 'activo')}>
                <option value="activo">Activo · puede ingresar</option>
                <option value="inactivo">Inactivo · no puede ingresar ni autorizar</option>
              </Select>
            )}
          </Campo>
          {cambiarPin && pin2.length > 0 && pin2 !== pin && <p className="text-xs text-destructive sm:col-span-2">Los PIN no coinciden.</p>}
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
              {error}
            </p>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={guardar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!puedeGuardar}>
            {guardar.isPending && <LoaderCircle className="animate-spin" />}
            {editando ? 'Guardar cambios' : 'Registrar usuario'}
          </Button>
        </div>
      </form>
    </div>
  );
}
