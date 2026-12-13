import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Barcode, Check, ChevronLeft, ChevronRight, CircleX, FileText, LoaderCircle, MessageCircle, Search, ShoppingBasket, SquarePen, Star, Tag } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { botonIcono, fmtFecha } from '@/features/ordenes-beneficio/campos';
import { ESTADO_REAL_OP, fechaHora, PROCESO } from '@/features/informes/InformeDespostePage';
import { Cuerpo, textoWhatsApp } from '@/features/informes/InformeDesposteDetallePage';
import { ModalTrasladoOT } from '@/features/despacho/ModalTrasladoOT';
import { useFichaOrdenProduccion } from './api';
import { SERVICIOS, nombreOrden } from './ListarOrdenesPage';

/* Ficha 2.0 de una orden de producción (al entrar desde Listar): los datos de la "ORDEN DE
 * PRODUCCIÓN" de FrigoAPP (número, servicio, fechas, cliente, referencia, estado, quién la
 * registró/cerró) y, debajo, el mismo informe de producción 2.0 (avisos, tarjetas, OT/OD,
 * producción, personal, salida, bitácora). Regla fantasma en quién registró / cerró. */

function Fila({ celdas }: { celdas: { etiqueta: string; valor: React.ReactNode; destacado?: boolean }[] }) {
  return (
    <dl className={cn('grid divide-y divide-border sm:divide-x sm:divide-y-0', celdas.length === 1 ? 'sm:grid-cols-1' : celdas.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3')}>
      {celdas.map((c) => (
        <div key={c.etiqueta} className="flex flex-col gap-0.5 px-4 py-3">
          <dt className="text-xs font-semibold text-muted-foreground">{c.etiqueta}</dt>
          <dd className={cn('text-sm', c.destacado && 'font-semibold text-primary')}>{c.valor}</dd>
        </div>
      ))}
    </dl>
  );
}

export function FichaOrdenProduccionPage() {
  const { servicio, id } = useParams();
  const { data: f, isLoading, isError } = useFichaOrdenProduccion(servicio, id);
  const s = f ? SERVICIOS[f.servicio] : null;
  const estado = f?.estadoReal ? ESTADO_REAL_OP[f.estadoReal] : null;
  const [otModal, setOtModal] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => {
    if (!f) return;
    const texto = textoWhatsApp(f);
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      window.prompt('Copia el texto:', texto);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/60 text-foreground/80">
            <Star className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="text-sm text-muted-foreground">
              <Link to="/orden-produccion/listar" className="hover:underline">
                Listar
              </Link>
            </p>
            <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
              Orden de producción {f ? nombreOrden(f.servicio, f.numero) : ''}
              {estado && <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', estado.clase)}>{estado.texto}</span>}
              {s && <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', s.clase)}>{s.label}</span>}
              {f?.proceso && <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', PROCESO[f.proceso].clase)}>{PROCESO[f.proceso].texto}</span>}
            </h1>
          </div>
        </div>
        {f && s && (
          <div role="toolbar" className="flex flex-wrap items-center gap-1">
            <Link to={f.anterior ? `/orden-produccion/listar/${f.servicio}/${f.anterior.id}` : '#'} aria-disabled={!f.anterior} title={f.anterior ? `${s.prefijo}${f.anterior.opNumber}` : 'No hay anterior'} className={cn(botonIcono, !f.anterior && 'pointer-events-none opacity-30')}>
              <ChevronLeft className="size-5" />
            </Link>
            <Link to={f.siguiente ? `/orden-produccion/listar/${f.servicio}/${f.siguiente.id}` : '#'} aria-disabled={!f.siguiente} title={f.siguiente ? `${s.prefijo}${f.siguiente.opNumber}` : 'No hay siguiente'} className={cn(botonIcono, !f.siguiente && 'pointer-events-none opacity-30')}>
              <ChevronRight className="size-5" />
            </Link>
            <span className="mx-1 h-6 w-px bg-border" />
            <Link to={`/orden-produccion/editar/${f.servicio}/${f.id}`} title="Editar información" className={botonIcono}>
              <SquarePen className="size-5" />
            </Link>
            <Link to={`${s.informe}/${f.id}`} title="Informe de producción" className={botonIcono}>
              <FileText className="size-5" />
            </Link>
            <Link to={`${s.informe}/${f.id}/embalaje`} title="Detalle de embalaje" className={botonIcono}>
              <Tag className="size-5" />
            </Link>
            {f.servicio === 'desposte' && (
              <Link to={`${s.informe}/${f.id}/embalaje-tiendas`} title="Embalaje x tiendas" className={botonIcono}>
                <ShoppingBasket className="size-5" />
              </Link>
            )}
            {f.servicio === 'desposte' ? (
              <Link to={`${s.informe}/${f.id}/traslado`} title="OD canal por canal" className={botonIcono}>
                <Barcode className="size-5" />
              </Link>
            ) : (
              f.odId && (
                <button type="button" onClick={() => setOtModal(f.odId!)} title="OT empaque por empaque" className={botonIcono}>
                  <Barcode className="size-5" />
                </button>
              )
            )}
            {f.servicio === 'desposte' && (
              <Link to={`/recibo-materia-prima/consultar-animal?codigo=OD${f.numeroTraslado}`} title="Canales de la OD en Consultar por número de animal" className={botonIcono}>
                <Search className="size-5" />
              </Link>
            )}
            <button type="button" onClick={() => void copiar()} title="Copiar resumen para WhatsApp" className={botonIcono}>
              {copiado ? <Check className="size-5 text-primary" /> : <MessageCircle className="size-5" />}
            </button>
            <Link to="/orden-produccion/listar" title="Cerrar y volver a la lista" aria-label="Cerrar y volver a la lista" className={botonIcono}>
              <CircleX className="size-6" />
            </Link>
          </div>
        )}
      </header>

      {isLoading && (
        <div className="flex h-40 items-center justify-center text-muted-foreground">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {isError && <Card className="px-5 py-6 text-sm text-destructive">No se encontró la orden o no se pudo cargar.</Card>}
      {f && s && (
        <>
          <Card className="divide-y divide-border overflow-hidden">
            <Fila
              celdas={[
                { etiqueta: 'Orden No.', valor: nombreOrden(f.servicio, f.numero), destacado: true },
                { etiqueta: 'Servicio', valor: `${s.label}${f.proceso ? ` · ${PROCESO[f.proceso].texto}` : ''}` },
                { etiqueta: 'Referencia', valor: `${nombreOrden(f.servicio, f.numero)}-${s.traslado}${f.numeroTraslado}` },
              ]}
            />
            <Fila
              celdas={[
                { etiqueta: 'Fec. de registro', valor: fmtFecha(f.fechaRegistro) },
                { etiqueta: 'Fec. de proceso', valor: fmtFecha(f.fecha) },
                { etiqueta: 'Fec. de sacrificio', valor: f.fechaSacrificio ? `${fmtFecha(f.fechaSacrificio)} (fijada a mano)` : f.fechasSacrificio.map(fmtFecha).join(', ') || '—' },
              ]}
            />
            <Fila
              celdas={[
                { etiqueta: 'Cliente', valor: f.clienteNit ? `${f.clienteNit} - ${f.cliente}` : f.cliente },
                { etiqueta: `Orden de traslado de M.P. (${s.mp}) a sala`, valor: `${s.traslado}${f.numeroTraslado} · ${fmtFecha(f.fechaTraslado)} · ${f.trasladoEstado === 'activo' ? 'abierta' : f.trasladoEstado === 'inactivo' ? 'inactiva (no sale en la estación)' : 'cerrada'}${f.servicio === 'acondicionamiento' ? ` · ${f.proceso === 'inyectado' ? 'Traslado Inyectado' : 'Traslado Porcionado'}` : ''}${f.otCompartida ? ` · compartida con ${f.otCompartida} OC` : ''}` },
              ]}
            />
            <Fila
              celdas={[
                { etiqueta: 'Registrada por', valor: `${f.creadoPor}${f.creadoAt ? ` · ${fechaHora(f.creadoAt)}` : ''}` },
                { etiqueta: 'Estado', valor: `${f.cerrada ? 'Cerrada' : 'Activa'}${f.cerradaAt ? ` · ${fechaHora(f.cerradaAt)}` : ''}${f.cerradaPor && f.cerradaPor !== '—' ? ` por ${f.cerradaPor}` : ''}${estado ? ` · ${estado.texto.toLowerCase()}` : ''}` },
                { etiqueta: 'Editable', valor: f.conMovimientos ? 'Solo estado y tipo (ya tiene movimientos)' : 'Servicio, OD/cliente, estado y tipo (sin movimientos)' },
              ]}
            />
          </Card>
          <Cuerpo r={f} tipo={f.servicio} onVerOT={setOtModal} />
          <p className="text-xs text-muted-foreground">Las órdenes de producción se abren y se cierran desde la estación (Canal Fría / Rotulado) en SIGPRO Operativo; aquí se consultan y en 04.5 se corrige su información.</p>
        </>
      )}
      <ModalTrasladoOT otId={otModal} onCerrar={() => setOtModal(null)} />
    </div>
  );
}
