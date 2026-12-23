import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { ChevronLeft, ChevronRight, LogOut, Menu, Settings, X } from 'lucide-react';
import '@fontsource/montserrat/800.css';
import logoSantaCruz from '@/assets/logo-santacruz.png';
import { useAuth } from '@/features/auth/auth-context';
import { cn } from '@/lib/utils';
import { tieneModulo } from '@/lib/permisos';
import { ROL_LABEL } from '@/lib/roles';
import { configuracionItems, menuPrincipal, type MenuGrupo, type NavItem } from './nav-config';

function initials(name: string) {
  return name
    .split(' ')
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() ?? '')
    .join('');
}

/** Cierra al hacer clic fuera o con Escape. */
function useCerrarFuera<T extends HTMLElement>(abierto: boolean, cerrar: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!abierto) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) cerrar();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && cerrar();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [abierto, cerrar]);
  return ref;
}

/** Mismo botón de barra que usa PLANTA/Operativo, pero solo icono: sin contorno, fondo al pasar el mouse o enfocar. */
const barraBtn =
  'flex size-10 shrink-0 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-accent active:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Barra superior con la misma paleta de PLANTA y el Operativo (fondo blanco, marca en oscuro):
 * menú de módulos a la izquierda, marca centrada y engranaje (configuración, usuario, salir) a
 * la derecha. El contenido va debajo, a todo el ancho.
 */
export function AppShell() {
  const [menuAbierto, setMenuAbierto] = useState(false);
  const location = useLocation();

  // Al navegar se cierra el cajón.
  useEffect(() => setMenuAbierto(false), [location.pathname]);

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-40 grid h-12 grid-cols-[1fr_auto_1fr] items-center border-b border-border bg-card px-2 text-foreground shadow-sm sm:h-14 sm:px-3">
        <div className="flex items-center">
          <button
            type="button"
            onClick={() => setMenuAbierto(true)}
            aria-label="Abrir menú de módulos"
            aria-expanded={menuAbierto}
            className={barraBtn}
          >
            <Menu className="size-6" />
          </button>
        </div>

        <NavLink to="/" className="flex items-center gap-2.5 rounded-lg px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Inicio">
          <span className="brillo-diamante shrink-0 rounded-full">
            <img src={logoSantaCruz} alt="Agropecuaria Santa Cruz" className="size-9 object-contain sm:size-11" />
          </span>
          <span className="texto-diamante font-marca text-2xl font-extrabold leading-none tracking-tight lg:text-[1.65rem]">SIGPRO</span>
        </NavLink>

        <div className="flex items-center justify-end">
          <MenuEngranaje />
        </div>
      </header>

      <CajonModulos abierto={menuAbierto} cerrar={() => setMenuAbierto(false)} />

      <main className="scrollbar-app flex flex-1 flex-col px-3 py-4 sm:px-6 sm:py-5 lg:px-8">
        <div className="mx-auto flex w-full max-w-[1480px] flex-1 flex-col">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

/** Menú principal: cajón lateral con los grupos numerados de FrigoAPP. Al tocar un grupo, la lista
 * se desliza y muestra sus submódulos con una flecha para volver (como en FrigoAPP). */
function CajonModulos({ abierto, cerrar }: { abierto: boolean; cerrar: () => void }) {
  const { user } = useAuth();
  const ref = useCerrarFuera<HTMLElement>(abierto, cerrar);
  const [codigoActivo, setCodigoActivo] = useState<string | null>(null);
  const grupos = menuPrincipal.map((g) => ({ ...g, items: g.items.filter((i) => tieneModulo(user, i.to)) })).filter((g) => !g.directo || g.items.length > 0);
  const grupoActivo = grupos.find((g) => g.codigo === codigoActivo) ?? null;

  // Al cerrar el cajón, volver a la lista de grupos (después de la animación de salida).
  useEffect(() => {
    if (abierto) return;
    const t = window.setTimeout(() => setCodigoActivo(null), 200);
    return () => window.clearTimeout(t);
  }, [abierto]);

  const vista = 'absolute inset-0 flex flex-col transition-transform duration-200 ease-out motion-reduce:transition-none';

  return (
    <>
      <div
        aria-hidden
        onClick={cerrar}
        className={cn(
          'fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-sm transition-opacity duration-200',
          abierto ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      />
      <aside
        ref={ref}
        aria-label="Menú principal"
        aria-hidden={!abierto}
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-80 max-w-[88vw] overflow-hidden border-r border-border bg-card text-foreground shadow-xl transition-transform duration-200 ease-out motion-reduce:transition-none',
          abierto ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        {/* Vista 1: grupos */}
        <div className={cn(vista, grupoActivo && '-translate-x-full')} aria-hidden={!!grupoActivo}>
          <EncabezadoCajon titulo="Menú principal" onCerrar={cerrar} />
          <nav className="scrollbar-app min-h-0 flex-1 overflow-y-auto">
            <ul className="py-1">
              {grupos.map((g) => (
                <li key={g.codigo}>
                  <FilaGrupo grupo={g} onAbrir={() => (g.directo ? cerrar() : setCodigoActivo(g.codigo))} />
                </li>
              ))}
            </ul>
          </nav>
        </div>

        {/* Vista 2: submódulos del grupo elegido */}
        <div className={cn(vista, !grupoActivo && 'translate-x-full')} aria-hidden={!grupoActivo}>
          <EncabezadoCajon titulo={grupoActivo ? `${grupoActivo.codigo}. ${grupoActivo.title}` : ''} onCerrar={cerrar} onVolver={() => setCodigoActivo(null)} />
          <nav className="scrollbar-app min-h-0 flex-1 overflow-y-auto">
            {grupoActivo?.items.length ? (
              <ul className="py-1">
                {grupoActivo.items.map((item) => (
                  <li key={item.to}>
                    <ItemMenu item={item} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-muted-foreground">Submódulos por definir.</p>
            )}
          </nav>
        </div>
      </aside>
    </>
  );
}

function EncabezadoCajon({ titulo, onCerrar, onVolver }: { titulo: string; onCerrar: () => void; onVolver?: () => void }) {
  return (
    <div className="relative flex h-12 shrink-0 items-center justify-center border-b border-border px-12 sm:h-14">
      {onVolver && (
        <button type="button" onClick={onVolver} aria-label="Volver al menú principal" className={cn(barraBtn, 'absolute left-2')}>
          <ChevronLeft className="size-5" />
        </button>
      )}
      <span className="truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">{titulo}</span>
      <button type="button" onClick={onCerrar} aria-label="Cerrar menú" className={cn(barraBtn, 'absolute right-2')}>
        <X className="size-5" />
      </button>
    </div>
  );
}

/** Fila de grupo: icono, número, nombre y chevron que lleva a la vista de sus submódulos. Un grupo
 * `directo` es un enlace a su único módulo (abre la vista enseguida). */
function FilaGrupo({ grupo, onAbrir }: { grupo: MenuGrupo; onAbrir: () => void }) {
  const Icono = grupo.icon;
  const clase = 'flex h-12 w-full items-center gap-3 px-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';
  const nombre = (
    <span className="min-w-0 flex-1 truncate text-[0.8rem] font-medium uppercase tracking-wide">
      <span className="tabular-nums">{grupo.codigo}.</span> {grupo.title}
    </span>
  );
  if (grupo.directo && grupo.items[0]) {
    return (
      <NavLink to={grupo.items[0].to} onClick={onAbrir} className={({ isActive }) => cn(clase, isActive ? 'bg-primary text-primary-foreground' : 'text-foreground/85 hover:bg-accent')}>
        {({ isActive }) => (
          <>
            <Icono className={cn('size-6 shrink-0', !isActive && 'text-foreground/70')} />
            {nombre}
          </>
        )}
      </NavLink>
    );
  }
  return (
    <button type="button" onClick={onAbrir} className={cn(clase, 'text-foreground/85 hover:bg-accent')}>
      <Icono className="size-6 shrink-0 text-foreground/70" />
      {nombre}
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

/** Submódulo: icono, código y nombre. Los que aún no existen en SIGPRO Web se ven atenuados. */
function ItemMenu({ item, conCodigo = false }: { item: NavItem; conCodigo?: boolean }) {
  const Icono = item.icon;
  const base = 'flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left text-[0.8rem] font-medium uppercase tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';
  const texto = (
    <span className="min-w-0 flex-1 leading-snug">
      {conCodigo && item.codigo && <span className="tabular-nums">{item.codigo}. </span>}
      {item.label}
    </span>
  );
  if (!item.disponible) {
    return (
      <span className={cn(base, 'cursor-default text-muted-foreground')} title="Pendiente de construir en SIGPRO Web">
        <Icono className="size-5 shrink-0 text-muted-foreground/70" />
        {texto}
        {conCodigo && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[0.6rem] font-semibold normal-case tracking-normal text-amber-800">Pronto</span>}
      </span>
    );
  }
  return (
    <NavLink to={item.to} className={({ isActive }) => cn(base, isActive ? 'bg-primary text-primary-foreground' : 'text-foreground/85 hover:bg-accent')}>
      {({ isActive }) => (
        <>
          <Icono className={cn('size-5 shrink-0', !isActive && 'text-foreground/70')} />
          {texto}
        </>
      )}
    </NavLink>
  );
}

/** Engranaje: abre el panel de configuración (cajón derecho, como en FrigoAPP). */
function MenuEngranaje() {
  const [abierto, setAbierto] = useState(false);
  const location = useLocation();
  useEffect(() => setAbierto(false), [location.pathname]);
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} aria-label="Configuración y cuenta" aria-expanded={abierto} className={barraBtn}>
        <Settings className={cn('size-6 transition-transform duration-300 motion-reduce:transition-none', abierto && 'rotate-90')} />
      </button>
      <CajonConfiguracion abierto={abierto} cerrar={() => setAbierto(false)} />
    </>
  );
}

/**
 * Panel de configuración: cajón a la derecha con el título "Configuración", los módulos numerados
 * de FrigoAPP (los pendientes atenuados), el usuario en sesión con "Salir" y la versión al pie.
 */
function CajonConfiguracion({ abierto, cerrar }: { abierto: boolean; cerrar: () => void }) {
  const { user, logout } = useAuth();
  const ref = useCerrarFuera<HTMLElement>(abierto, cerrar);
  const area = user ? (ROL_LABEL[user.role] ?? user.role) : '';
  const config = configuracionItems.filter((i) => tieneModulo(user, i.to));
  return (
    <>
      <div aria-hidden onClick={cerrar} className={cn('fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-sm transition-opacity duration-200', abierto ? 'opacity-100' : 'pointer-events-none opacity-0')} />
      <aside
        ref={ref}
        aria-label="Configuración"
        aria-hidden={!abierto}
        className={cn(
          'fixed inset-y-0 right-0 z-50 flex w-80 max-w-[88vw] flex-col border-l border-border bg-card text-foreground shadow-xl transition-transform duration-200 ease-out motion-reduce:transition-none',
          abierto ? 'translate-x-0' : 'translate-x-full',
        )}
      >
        <EncabezadoCajon titulo="Configuración" onCerrar={cerrar} />
        <nav className="scrollbar-app min-h-0 flex-1 overflow-y-auto">
          {config.length ? (
            <ul className="py-1">
              {config.map((item) => (
                <li key={item.to}>
                  <ItemMenu item={item} conCodigo />
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-6 text-sm text-muted-foreground">No tienes módulos de configuración asignados.</p>
          )}
        </nav>
        <div className="shrink-0 border-t border-border">
          <div className="flex items-center gap-2.5 px-4 py-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">{user ? initials(user.fullName) : '—'}</div>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm font-medium">{user?.fullName ?? 'Usuario'}</p>
              <p className="truncate text-xs text-muted-foreground">
                {area}
                {user?.documentId ? ` · CC ${user.documentId}` : ''}
              </p>
            </div>
            <button type="button" onClick={logout} title="Salir" className={cn(barraBtn, 'text-muted-foreground hover:text-foreground')}>
              <LogOut className="size-5" />
              <span className="sr-only">Salir</span>
            </button>
          </div>
          <p className="border-t border-border px-4 py-2 text-center text-xs text-muted-foreground">SIGPRO Web · Grupo Santacruz</p>
        </div>
      </aside>
    </>
  );
}
