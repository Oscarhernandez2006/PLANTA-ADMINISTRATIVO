import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarAccion } from '../../common/auth/acciones';
import { asegurarModulo } from '../../common/auth/modulos';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { EditarHistoricoDto } from './consolidado-historico.dto';
import { idsFantasma, nombreVisible } from '../../common/fantasma';

export const MODULO_CONSOLIDADO_HISTORICO = '/recibo-materia-prima/consolidado-historico';

const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const num = (v: unknown) => (v == null ? 0 : Number(v));
const r1 = (n: number) => Math.round(n * 10) / 10;
const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const sumarDias = (f: string, n: number) => {
  const d = new Date(`${f}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
const restarAnio = (f: string) => {
  const [y, m, d] = f.split('-').map(Number);
  // 29 de febrero → 28 de febrero del año anterior.
  const dia = m === 2 && d === 29 ? 28 : d;
  return `${y - 1}-${String(m).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
};

export interface FiltrosConsolidado {
  firmador: string | null;
  proveedor: string | null;
  cliente: string | null;
  municipio: string | null;
}

interface ResumenCrudo {
  lotes: number;
  reses: number;
  kg_pie: number;
  kg_canal: number;
  kg_piel: number;
  pie_con_canal: number;
  canal_con_pie: number;
}

/** Campos del lote que se pueden corregir desde el informe y su columna en la tabla. */
const CAMPOS_EDITABLES = {
  fecha: 'fecha',
  proveedor: 'proveedor',
  firmador: 'firmador',
  cliente: 'cliente',
  procedencia: 'granja',
  municipio: 'municipio',
  guia: 'guiaIca',
  lote: 'lote',
  novillo: 'novillo',
  novilla: 'novilla',
  vaca: 'vaca',
  toro: 'toro',
  bufalo: 'bufalo',
  pielKg: 'pieles',
  pepKg: 'pesoPieKg',
  pecKg: 'pesoCalienteKg',
} as const;
type CampoEditable = keyof typeof CAMPOS_EDITABLES;

/**
 * 02.0 Informe consolidado histórico: lotes del histórico de beneficio (el Excel de la planta más
 * las OB que ya terminaron Canal Caliente) con el resumen del periodo, el periodo anterior, el
 * mismo periodo del año anterior, la serie mensual de los dos últimos años, los acumulados por
 * firmador/proveedor/municipio del periodo anterior (para el ranking) y la edición de lotes con
 * historial.
 */
@Injectable()
export class ConsolidadoHistoricoService {
  constructor(private readonly prisma: PrismaService) {}

  async informe(ctx: AuthContext, desdeParam?: string, hastaParam?: string, filtrosParam?: Partial<Record<keyof FiltrosConsolidado, string | undefined>>) {
    await asegurarModulo(this.prisma, ctx, MODULO_CONSOLIDADO_HISTORICO);
    const hoy = plantToday();
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) {
      throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    }
    const desde = desdeParam ?? hoy;
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const plantId = ctx.plantId;
    const filtros: FiltrosConsolidado = {
      firmador: filtrosParam?.firmador?.trim() || null,
      proveedor: filtrosParam?.proveedor?.trim() || null,
      cliente: filtrosParam?.cliente?.trim() || null,
      municipio: filtrosParam?.municipio?.trim() || null,
    };

    // Condición común (planta, no borrados y filtros de texto); el rango de fechas cambia por consulta.
    const base = Prisma.sql`h.plant_id = ${plantId}::uuid and h.deleted_at is null
      and (${filtros.firmador}::text is null or h.firmador = ${filtros.firmador})
      and (${filtros.proveedor}::text is null or h.proveedor = ${filtros.proveedor})
      and (${filtros.cliente}::text is null or h.cliente = ${filtros.cliente})
      and (${filtros.municipio}::text is null or h.municipio = ${filtros.municipio})`;
    const entre = (d: string, h: string) => Prisma.sql`h.fecha between ${plantDateOnly(d)} and ${plantDateOnly(h)}`;
    const resumenSql = (d: string, h: string) => this.prisma.$queryRaw<ResumenCrudo[]>`
      select count(*)::int lotes,
             coalesce(sum(h.novillo + h.novilla + h.vaca + h.toro + h.bufalo), 0)::int reses,
             coalesce(sum(h.peso_pie_kg), 0)::float kg_pie,
             coalesce(sum(h.peso_caliente_kg), 0)::float kg_canal,
             coalesce(sum(h.pieles), 0)::float kg_piel,
             coalesce(sum(h.peso_pie_kg) filter (where h.peso_caliente_kg > 0 and h.peso_pie_kg > 0), 0)::float pie_con_canal,
             coalesce(sum(h.peso_caliente_kg) filter (where h.peso_caliente_kg > 0 and h.peso_pie_kg > 0), 0)::float canal_con_pie
      from historico_beneficio h
      where ${base} and ${entre(d, h)}`;
    const acumuladoSql = (col: 'firmador' | 'proveedor' | 'municipio', d: string, h: string) => this.prisma.$queryRaw<{ nombre: string; reses: number; kg_canal: number }[]>`
      select ${Prisma.raw(`h.${col}`)} nombre,
             sum(h.novillo + h.novilla + h.vaca + h.toro + h.bufalo)::int reses,
             coalesce(sum(h.peso_caliente_kg), 0)::float kg_canal
      from historico_beneficio h
      where ${base} and ${entre(d, h)} and ${Prisma.raw(`h.${col}`)} is not null and ${Prisma.raw(`h.${col}`)} <> ''
      group by 1`;
    const opcionesSql = (col: 'firmador' | 'proveedor' | 'cliente' | 'municipio') => this.prisma.$queryRaw<{ v: string }[]>`
      select distinct ${Prisma.raw(`h.${col}`)} v from historico_beneficio h
      where h.plant_id = ${plantId}::uuid and h.deleted_at is null and ${Prisma.raw(`h.${col}`)} is not null and ${Prisma.raw(`h.${col}`)} <> ''
      order by 1`;

    // Periodo anterior de la misma duración y mismo rango del año pasado.
    const dias = Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000) + 1;
    const antHasta = sumarDias(desde, -1);
    const antDesde = sumarDias(antHasta, -(dias - 1));
    const aaDesde = restarAnio(desde);
    const aaHasta = restarAnio(hasta);
    // Serie mensual: el año de `hasta` y el anterior completos.
    const anio = Number(hasta.slice(0, 4));
    const mensualDesde = `${anio - 1}-01-01`;
    const mensualHasta = `${anio}-12-31`;

    const [filas, resumenAnt, resumenAA, antFirmador, antProveedor, antMunicipio, mensual, firmadores, proveedores, clientes, municipios, ritmo] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select h.id, h.fecha, h.proveedor, h.firmador, h.cliente, h.granja, h.municipio, h.guia_ica, h.lote,
               h.novillo, h.novilla, h.vaca, h.toro, h.bufalo, h.pieles,
               h.peso_pie_kg::float peso_pie_kg, h.peso_caliente_kg::float peso_caliente_kg,
               ob.reference ob, h.updated_at, h.created_at,
               (select count(*) from historico_beneficio_edicion e join app_user u on u.id = e.edited_by where e.historico_beneficio_id = h.id and u.role <> 'desarrollador')::int ediciones
        from historico_beneficio h
        left join orden_beneficio ob on ob.id = h.orden_beneficio_id
        where ${base} and ${entre(desde, hasta)}
        order by h.fecha asc, h.lote asc nulls last, h.created_at asc`,
      resumenSql(antDesde, antHasta),
      resumenSql(aaDesde, aaHasta),
      acumuladoSql('firmador', antDesde, antHasta),
      acumuladoSql('proveedor', antDesde, antHasta),
      acumuladoSql('municipio', antDesde, antHasta),
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        select extract(year from h.fecha)::int anio, extract(month from h.fecha)::int mes,
               count(*)::int lotes,
               sum(h.novillo + h.novilla + h.vaca + h.toro + h.bufalo)::int reses,
               sum(h.novillo)::int novillo, sum(h.novilla)::int novilla, sum(h.vaca)::int vaca, sum(h.toro)::int toro, sum(h.bufalo)::int bufalo,
               coalesce(sum(h.peso_pie_kg), 0)::float kg_pie,
               coalesce(sum(h.peso_caliente_kg), 0)::float kg_canal,
               coalesce(sum(h.peso_pie_kg) filter (where h.peso_caliente_kg > 0 and h.peso_pie_kg > 0), 0)::float pie_con_canal,
               coalesce(sum(h.peso_caliente_kg) filter (where h.peso_caliente_kg > 0 and h.peso_pie_kg > 0), 0)::float canal_con_pie
        from historico_beneficio h
        where ${base} and ${entre(mensualDesde, mensualHasta)}
        group by 1, 2
        order by 1, 2`,
      opcionesSql('firmador'),
      opcionesSql('proveedor'),
      opcionesSql('cliente'),
      opcionesSql('municipio'),
      // Ritmo del año de `hasta`: acumulado a la última fecha con datos y promedio diario de los últimos 90 días.
      this.prisma.$queryRaw<{ ultima: Date | null; reses_anio: number; kg_anio: number; reses_90: number; kg_90: number }[]>`
        with u as (
          select max(h.fecha) ultima from historico_beneficio h
          where ${base} and ${entre(`${anio}-01-01`, `${anio}-12-31`)}
        )
        select u.ultima,
               coalesce(sum(h.novillo + h.novilla + h.vaca + h.toro + h.bufalo), 0)::int reses_anio,
               coalesce(sum(h.peso_caliente_kg), 0)::float kg_anio,
               coalesce(sum(h.novillo + h.novilla + h.vaca + h.toro + h.bufalo) filter (where h.fecha > u.ultima - 90), 0)::int reses_90,
               coalesce(sum(h.peso_caliente_kg) filter (where h.fecha > u.ultima - 90), 0)::float kg_90
        from u left join historico_beneficio h on ${base} and h.fecha between ${plantDateOnly(`${anio}-01-01`)} and u.ultima
        group by u.ultima`,
    ]);

    const resumen = (r: ResumenCrudo | undefined, d: string, h: string) => ({
      desde: d,
      hasta: h,
      lotes: num(r?.lotes),
      reses: num(r?.reses),
      kgPie: num(r?.kg_pie),
      kgCanal: num(r?.kg_canal),
      kgPiel: num(r?.kg_piel),
      rendimiento: r && r.pie_con_canal > 0 ? r1((r.canal_con_pie / r.pie_con_canal) * 100) : null,
      promKg: r && r.reses > 0 && r.kg_canal > 0 ? r1(r.kg_canal / r.reses) : null,
    });
    const acumulado = (l: { nombre: string; reses: number; kg_canal: number }[]) => l.map((x) => ({ nombre: x.nombre, reses: num(x.reses), kgCanal: num(x.kg_canal) }));

    const rit = ritmo[0];
    const ultima = rit?.ultima ? iso(rit.ultima) : null;
    let proyeccion: { anio: string; ultimaFecha: string; resesALaFecha: number; kgCanalALaFecha: number; resesPorDia: number; kgCanalPorDia: number; diasRestantes: number; resesProyectadas: number; kgCanalProyectado: number } | null = null;
    if (ultima) {
      const finAnio = `${anio}-12-31`;
      const diasRestantes = Math.max(0, Math.round((Date.parse(finAnio) - Date.parse(ultima)) / 86_400_000));
      const diasBase = Math.min(90, Math.round((Date.parse(ultima) - Date.parse(`${anio}-01-01`)) / 86_400_000) + 1);
      const resesPorDia = diasBase > 0 ? num(rit.reses_90) / diasBase : 0;
      const kgPorDia = diasBase > 0 ? num(rit.kg_90) / diasBase : 0;
      proyeccion = {
        anio: String(anio),
        ultimaFecha: ultima,
        resesALaFecha: num(rit.reses_anio),
        kgCanalALaFecha: num(rit.kg_anio),
        resesPorDia: r1(resesPorDia),
        kgCanalPorDia: Math.round(kgPorDia),
        diasRestantes,
        resesProyectadas: Math.round(num(rit.reses_anio) + resesPorDia * diasRestantes),
        kgCanalProyectado: Math.round(num(rit.kg_anio) + kgPorDia * diasRestantes),
      };
    }

    return {
      desde,
      hasta,
      filtros,
      opciones: {
        firmadores: firmadores.map((f) => f.v),
        proveedores: proveedores.map((f) => f.v),
        clientes: clientes.map((f) => f.v),
        municipios: municipios.map((f) => f.v),
      },
      filas: filas.map((f) => {
        const reses = { novillo: num(f.novillo), novilla: num(f.novilla), vaca: num(f.vaca), toro: num(f.toro), bufalo: num(f.bufalo) };
        const totales = reses.novillo + reses.novilla + reses.vaca + reses.toro + reses.bufalo;
        const pecKg = f.peso_caliente_kg == null ? null : num(f.peso_caliente_kg);
        const pepKg = f.peso_pie_kg == null ? null : num(f.peso_pie_kg);
        return {
          id: f.id as string,
          fecha: iso(f.fecha as Date),
          proveedor: texto(f.proveedor),
          firmador: texto(f.firmador),
          cliente: texto(f.cliente),
          procedencia: texto(f.granja),
          municipio: texto(f.municipio),
          guia: texto(f.guia_ica),
          lote: f.lote == null ? null : num(f.lote),
          ...reses,
          totales,
          pielKg: f.pieles == null ? null : num(f.pieles),
          pepKg,
          pecKg,
          promKg: pecKg != null && totales > 0 ? r1(pecKg / totales) : null,
          rendimiento: pecKg != null && pepKg != null && pepKg > 0 ? r1((pecKg / pepKg) * 100) : null,
          deOrden: f.ob != null,
          ob: f.ob == null ? null : num(f.ob),
          ediciones: num(f.ediciones),
        };
      }),
      anterior: resumen(resumenAnt[0], antDesde, antHasta),
      anioAnterior: resumen(resumenAA[0], aaDesde, aaHasta),
      anteriorPor: { firmador: acumulado(antFirmador), proveedor: acumulado(antProveedor), municipio: acumulado(antMunicipio) },
      mensual: mensual.map((m) => ({
        anio: num(m.anio),
        mes: num(m.mes),
        lotes: num(m.lotes),
        reses: num(m.reses),
        novillo: num(m.novillo),
        novilla: num(m.novilla),
        vaca: num(m.vaca),
        toro: num(m.toro),
        bufalo: num(m.bufalo),
        kgPie: num(m.kg_pie),
        kgCanal: num(m.kg_canal),
        rendimiento: num(m.pie_con_canal) > 0 ? r1((num(m.canal_con_pie) / num(m.pie_con_canal)) * 100) : null,
      })),
      proyeccion,
    };
  }

  /** Historial de correcciones de un lote (quién, cuándo, campo, antes → después). */
  async ediciones(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_CONSOLIDADO_HISTORICO);
    const lote = await this.prisma.historicoBeneficio.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null }, select: { id: true } });
    if (!lote) throw new NotFoundException('El lote no existe.');
    const lista = await this.prisma.historicoBeneficioEdicion.findMany({ where: { historicoId: id }, orderBy: { editedAt: 'desc' } });
    const ids = [...new Set(lista.map((e) => e.editedById))];
    const usuarios = ids.length ? await this.prisma.appUser.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, role: true } }) : [];
    const nombre = new Map(usuarios.map((u) => [u.id, nombreVisible(u)]));
    const ocultos = idsFantasma(usuarios);
    return lista.filter((e) => !ocultos.has(e.editedById)).map((e) => ({
      id: e.id,
      campo: e.campo,
      valorAnterior: e.valorAnterior,
      valorNuevo: e.valorNuevo,
      motivo: e.motivo,
      usuario: nombre.get(e.editedById) ?? '—',
      fecha: e.editedAt.toISOString(),
    }));
  }

  /**
   * Corrige un lote del histórico. Solo cambia los campos enviados que difieran del valor actual;
   * cada cambio queda en `historico_beneficio_edicion`. Los lotes generados desde una OB no se
   * editan aquí (se corrigen en la orden, en Pieles o en Canal Caliente, y el histórico se rehace).
   */
  async editar(ctx: AuthContext, id: string, dto: EditarHistoricoDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_CONSOLIDADO_HISTORICO);
    await asegurarAccion(this.prisma, ctx, MODULO_CONSOLIDADO_HISTORICO, 'editar');
    const actual = await this.prisma.historicoBeneficio.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null } });
    if (!actual) throw new NotFoundException('El lote no existe.');
    if (actual.ordenBeneficioId) {
      throw new BadRequestException('Este lote viene de una orden de beneficio de SIGPRO: corrígelo en la orden (Pieles o Canal Caliente), no en el histórico.');
    }

    const valorActual = (campo: CampoEditable): string | null => {
      const col = CAMPOS_EDITABLES[campo];
      const v = actual[col];
      if (v == null) return null;
      if (v instanceof Date) return iso(v);
      if (typeof v === 'object' && 'toNumber' in v) return String(Number(v));
      return String(v);
    };
    const data: Prisma.HistoricoBeneficioUncheckedUpdateInput = {};
    const cambios: { campo: string; valorAnterior: string | null; valorNuevo: string | null }[] = [];
    const registrar = (campo: CampoEditable, nuevo: string | null, valorBd: unknown) => {
      const antes = valorActual(campo);
      if (antes === nuevo) return;
      (data as Record<string, unknown>)[CAMPOS_EDITABLES[campo]] = valorBd;
      cambios.push({ campo, valorAnterior: antes, valorNuevo: nuevo });
    };

    if (dto.fecha !== undefined) registrar('fecha', dto.fecha, plantDateOnly(dto.fecha));
    for (const campo of ['proveedor', 'firmador', 'cliente', 'procedencia', 'municipio', 'guia'] as const) {
      const v = dto[campo];
      if (v !== undefined) registrar(campo, v, v);
    }
    for (const campo of ['lote', 'novillo', 'novilla', 'vaca', 'toro', 'bufalo', 'pielKg'] as const) {
      const v = dto[campo];
      if (v !== undefined) registrar(campo, v == null ? null : String(v), v);
    }
    for (const campo of ['pepKg', 'pecKg'] as const) {
      const v = dto[campo];
      if (v !== undefined) registrar(campo, v == null ? null : String(v), v);
    }
    if (!cambios.length) return { cambios: 0 };

    const reses = { novillo: actual.novillo, novilla: actual.novilla, vaca: actual.vaca, toro: actual.toro, bufalo: actual.bufalo, ...Object.fromEntries(cambios.filter((c) => c.campo in { novillo: 1, novilla: 1, vaca: 1, toro: 1, bufalo: 1 }).map((c) => [c.campo, Number(c.valorNuevo ?? 0)])) };
    if (Object.values(reses).reduce((a, b) => a + Number(b), 0) <= 0) throw new BadRequestException('El lote debe tener al menos una res.');

    const motivo = dto.motivo?.trim() || null;
    await this.prisma.$transaction([
      this.prisma.historicoBeneficio.update({ where: { id }, data }),
      this.prisma.historicoBeneficioEdicion.createMany({ data: cambios.map((c) => ({ historicoId: id, campo: c.campo, valorAnterior: c.valorAnterior, valorNuevo: c.valorNuevo, motivo, editedById: ctx.userId })) }),
    ]);
    return { cambios: cambios.length };
  }
}
