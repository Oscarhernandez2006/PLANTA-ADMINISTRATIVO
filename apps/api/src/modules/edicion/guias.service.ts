import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PesoCamionStatus, Prisma } from '@prisma/client';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { asegurarModulo } from '../../common/auth/modulos';
import { idsFantasma, nombreVisible } from '../../common/fantasma';
import { plantDateOnly, plantToday } from '../../common/plant-date';
import { codigoAnimal, consecutivoBasesDia, consecutivoBasesSemana, turnoDiario } from '../../common/turno-semanal';
import { AdjuntoGuiaDto, EditarGuiaDto } from './dto/edicion.dto';

export const MODULO_EDITAR_GUIA = '/recibo-materia-prima/editar-guia';
const esFecha = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Guía Sanitaria de Movilización Interna del ICA: año (2) + especie (letra) + oficina y consecutivo (dígitos). */
export const FORMATO_GUIA_ICA = /^\d{2}[A-Z]\d{12,17}$/;
/** Desde esta llegada se exige fecha de expedición y guía escaneada; las anteriores no se marcan. */
const CONTROL_DOCUMENTAL_DESDE = '2026-12-13';
/** Carpeta de los adjuntos (PDF de guías). En Dokploy debe ser un volumen. */
const ADJUNTOS_DIR = process.env.ADJUNTOS_DIR?.trim() || join(process.cwd(), 'adjuntos');

export type EstadoGuia = 'en_bascula' | 'pesada_sin_orden' | 'parcial' | 'en_orden' | 'en_sacrificio' | 'cerrada';

/* Editar guía 2.0: la guía de movilización es la llave y no cambia. Se editan cliente, procedencia,
 * proveedor, placa, conductor, cantidad declarada, referencia de lote, fechas de la guía ICA,
 * estado (abierta/cerrada en Peso en Pie) y nota; lo que llevan copiado los animales de Peso en
 * Pie se actualiza también. La lista y la ficha traen el recorrido (báscula → OB → Box → Pieles →
 * Canal), los pesos camión vs báscula, los avisos y la bitácora. Los adjuntos (la guía escaneada
 * en PDF) se guardan en disco y la ficha en `peso_camion_adjunto`. */

@Injectable()
export class GuiasService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(ctx: AuthContext, desdeParam?: string, hastaParam?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_GUIA);
    if ((desdeParam != null && !esFecha(desdeParam)) || (hastaParam != null && !esFecha(hastaParam))) {
      throw new BadRequestException('Las fechas deben tener el formato AAAA-MM-DD.');
    }
    const desde = desdeParam ?? plantToday();
    const hasta = hastaParam ?? desde;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser mayor que la final.');
    const filas = await this.resumir(ctx, { plantId: ctx.plantId, deletedAt: null, date: { gte: plantDateOnly(desde), lte: plantDateOnly(hasta) } }, 1000);
    return { desde, hasta, filas };
  }

  /** Id de la guía por su número (para abrir /editar-guia?guia=26B…). */
  async porNumero(ctx: AuthContext, guia: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_GUIA);
    const g = await this.prisma.pesoCamion.findFirst({ where: { plantId: ctx.plantId, deletedAt: null, guia: guia.trim().toUpperCase() }, orderBy: { date: 'desc' }, select: { id: true } });
    if (!g) throw new NotFoundException(`No hay ninguna guía ${guia}.`);
    return { id: g.id };
  }

  /** Resumen de cada guía: recorrido, pesos, avisos y bitácora. */
  private async resumir(ctx: AuthContext, where: Prisma.PesoCamionWhereInput, take: number) {
    const camiones = await this.prisma.pesoCamion.findMany({
      where,
      orderBy: [{ date: 'desc' }, { reference: 'desc' }],
      take,
      select: {
        id: true, reference: true, referenciaLote: true, date: true, guia: true, cliente: true, procedencia: true, proveedor: true, placa: true, conductor: true, cantidad: true, entrada: true, salida: true, netoKg: true, pesoPromedioKg: true, status: true, pieStatus: true, repesajeRonda: true, observaciones: true, guiaExpedicion: true, guiaVence: true, createdAt: true, createdById: true,
        bitacora: { select: { userId: true } },
        adjuntos: { where: { deletedAt: null }, select: { id: true } },
      },
    });
    const guias = [...new Set(camiones.map((c) => c.guia?.trim()).filter((g): g is string => !!g))];
    const [pies, ordenes, repetidas, catalogos] = await Promise.all([
      guias.length ? this.prisma.pesoEnPie.findMany({ where: { plantId: ctx.plantId, deletedAt: null, guia: { in: guias } }, select: { guia: true, animalCount: true, pesoTotalKg: true, tipoPesaje: true, ordenBeneficioId: true, ordenSequence: true, createdAt: true, corral: true } }) : [],
      guias.length ? this.prisma.ordenBeneficio.findMany({ where: { plantId: ctx.plantId, deletedAt: null, guias: { hasSome: guias } }, select: { id: true, reference: true, guias: true, animalCount: true, status: true, canalCalienteCerradaAt: true, eventos: { select: { sequence: true, pesoPielKg: true, canalPiezas: { select: { id: true } } } } } }) : [],
      guias.length ? this.prisma.pesoCamion.groupBy({ by: ['guia'], where: { plantId: ctx.plantId, deletedAt: null, guia: { in: guias } }, _count: { _all: true } }) : [],
      Promise.all([
        this.prisma.cliente.findMany({ where: { active: true }, select: { concepto: true } }),
        this.prisma.proveedor.findMany({ where: { active: true }, select: { concepto: true } }),
        this.prisma.procedencia.findMany({ where: { active: true }, select: { concepto: true } }),
      ]),
    ]);
    const ids = [...new Set(camiones.flatMap((c) => [c.createdById, ...c.bitacora.map((b) => b.userId)]))];
    const usuarios = ids.length ? await this.prisma.appUser.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, role: true } }) : [];
    const nombre = new Map(usuarios.map((u) => [u.id, nombreVisible(u)]));
    const ocultos = idsFantasma(usuarios);
    const repetida = new Map(repetidas.map((r) => [r.guia ?? '', r._count._all]));
    const enCatalogo = { clientes: new Set(catalogos[0].map((x) => x.concepto)), proveedores: new Set(catalogos[1].map((x) => x.concepto)), procedencias: new Set(catalogos[2].map((x) => x.concepto)) };
    const placasDia = new Map<string, number>();
    for (const c of camiones) if (c.placa) placasDia.set(`${iso(c.date)}|${c.placa.trim().toUpperCase()}`, (placasDia.get(`${iso(c.date)}|${c.placa.trim().toUpperCase()}`) ?? 0) + 1);
    const hoy = plantToday();

    return camiones.map((c) => {
      const g = c.guia?.trim() ?? '';
      const animales = pies.filter((p) => p.guia?.trim() === g);
      const obs = ordenes.filter((o) => o.guias.includes(g));
      const pesados = animales.reduce((s, a) => s + a.animalCount, 0);
      const kgPie = animales.reduce((s, a) => s + Number(a.pesoTotalKg ?? 0), 0);
      const libres = animales.filter((a) => !a.ordenBeneficioId).reduce((s, a) => s + a.animalCount, 0);
      const enOrden = pesados - libres;
      const porOrden = new Map(obs.map((o) => [o.id, o]));
      let box = 0, pieles = 0, canal = 0;
      for (const a of animales) {
        const o = a.ordenBeneficioId ? porOrden.get(a.ordenBeneficioId) : undefined;
        const e = o?.eventos.find((x) => x.sequence === a.ordenSequence);
        if (e) {
          box += 1;
          if (e.pesoPielKg != null) pieles += 1;
          if (e.canalPiezas.length) canal += 1;
        }
      }
      const neto = c.netoKg == null ? null : Number(c.netoKg);
      const diferencia = neto != null && kgPie > 0 ? r2(neto - kgPie) : null;
      const diferenciaPct = diferencia != null && neto ? r2((diferencia / neto) * 100) : null;
      const promediado = animales.some((a) => a.tipoPesaje === 'promediado');
      const primerPesaje = animales.length ? new Date(Math.min(...animales.map((a) => a.createdAt.getTime()))) : null;
      const ultimoPesaje = animales.length ? new Date(Math.max(...animales.map((a) => a.createdAt.getTime()))) : null;
      const todasCerradas = obs.length > 0 && obs.every((o) => o.canalCalienteCerradaAt || o.status === 'procesado');
      const estadoReal: EstadoGuia = c.pieStatus === PesoCamionStatus.abierta ? 'en_bascula' : pesados === 0 ? 'en_bascula' : libres === pesados ? 'pesada_sin_orden' : libres > 0 ? 'parcial' : todasCerradas && canal >= pesados ? 'cerrada' : box > 0 ? 'en_sacrificio' : 'en_orden';

      const avisos: { texto: string; grave: boolean }[] = [];
      if (c.cantidad != null && pesados > 0 && c.cantidad !== pesados) avisos.push({ texto: `Declarados ${c.cantidad}, pesados ${pesados}.`, grave: Math.abs(c.cantidad - pesados) > 1 });
      if (diferenciaPct != null && Math.abs(diferenciaPct) > 2) avisos.push({ texto: `Camión ${neto!.toLocaleString('en-US')} kg vs báscula ${r1(kgPie).toLocaleString('en-US')} kg (${diferenciaPct > 0 ? '+' : ''}${diferenciaPct} %).`, grave: Math.abs(diferenciaPct) > 5 });
      if (promediado) avisos.push({ texto: 'Pesada por lote (peso promediado por animal).', grave: false });
      if (g && (repetida.get(g) ?? 0) > 1) avisos.push({ texto: `El número de guía se repite en ${repetida.get(g)} registros de Peso en Camión.`, grave: true });
      if (c.placa && (placasDia.get(`${iso(c.date)}|${c.placa.trim().toUpperCase()}`) ?? 0) > 1) avisos.push({ texto: `La placa ${c.placa} entró más de una vez ese día.`, grave: false });
      if (libres > 0 && ultimoPesaje && c.pieStatus === PesoCamionStatus.cerrada) {
        const horas = (Date.now() - ultimoPesaje.getTime()) / 3_600_000;
        if (horas > 4) avisos.push({ texto: `${libres} ${libres === 1 ? 'animal pesado espera' : 'animales pesados esperan'} orden de beneficio hace ${horas < 48 ? `${Math.round(horas)} h` : `${Math.floor(horas / 24)} días`}.`, grave: horas > 24 });
      }
      if (c.pieStatus === PesoCamionStatus.abierta && (Date.now() - c.createdAt.getTime()) / 3_600_000 > 24) avisos.push({ texto: 'Guía abierta en báscula hace más de 24 h.', grave: true });
      if (g && !FORMATO_GUIA_ICA.test(g)) avisos.push({ texto: 'El número no tiene el formato de guía ICA (año + letra de especie + dígitos).', grave: false });
      else if (g && g.slice(0, 2) !== iso(c.date)!.slice(2, 4)) avisos.push({ texto: `La guía es del año 20${g.slice(0, 2)} y la llegada es de ${iso(c.date)!.slice(0, 4)}.`, grave: false });
      if (c.guiaVence && iso(c.guiaVence)! < iso(c.date)!) avisos.push({ texto: `La guía venció el ${iso(c.guiaVence)} y el ganado llegó el ${iso(c.date)}.`, grave: true });
      const controlDocumental = iso(c.date)! >= CONTROL_DOCUMENTAL_DESDE;
      if (controlDocumental && !c.guiaExpedicion) avisos.push({ texto: 'Sin fecha de expedición de la guía ICA.', grave: false });
      if (c.cliente && !enCatalogo.clientes.has(c.cliente)) avisos.push({ texto: `Cliente "${c.cliente}" no está en el catálogo.`, grave: false });
      if (c.proveedor && !enCatalogo.proveedores.has(c.proveedor)) avisos.push({ texto: `Proveedor "${c.proveedor}" no está en el catálogo.`, grave: false });
      if (c.procedencia && !enCatalogo.procedencias.has(c.procedencia)) avisos.push({ texto: `Procedencia "${c.procedencia}" no está en el catálogo.`, grave: false });
      if (controlDocumental && !c.adjuntos.length && iso(c.date)! <= hoy) avisos.push({ texto: 'Sin la guía escaneada (adjunto).', grave: false });

      return {
        id: c.id,
        reference: c.reference,
        referenciaLote: c.referenciaLote,
        date: iso(c.date)!,
        llegadaAt: c.createdAt.toISOString(),
        creadaPor: nombre.get(c.createdById) ?? '—',
        guia: c.guia,
        cliente: c.cliente,
        procedencia: c.procedencia,
        proveedor: c.proveedor,
        placa: c.placa,
        conductor: c.conductor,
        cantidad: c.cantidad,
        entradaKg: c.entrada == null ? null : Number(c.entrada),
        salidaKg: c.salida == null ? null : Number(c.salida),
        netoKg: neto,
        pesoPromedioKg: c.pesoPromedioKg == null ? null : Number(c.pesoPromedioKg),
        repesajeRonda: c.repesajeRonda,
        estado: c.pieStatus === PesoCamionStatus.abierta ? ('activo' as const) : ('inactivo' as const),
        estadoReal,
        observaciones: c.observaciones,
        guiaExpedicion: iso(c.guiaExpedicion),
        guiaVence: iso(c.guiaVence),
        pesados,
        libres,
        enOrden,
        kgPie: r2(kgPie),
        pesoPromedioPie: pesados ? r1(kgPie / pesados) : null,
        diferenciaKg: diferencia,
        diferenciaPct,
        promediado,
        corrales: [...new Set(animales.map((a) => a.corral?.trim()).filter(Boolean))] as string[],
        primerPesaje: primerPesaje?.toISOString() ?? null,
        ultimoPesaje: ultimoPesaje?.toISOString() ?? null,
        box,
        pieles,
        canal,
        ordenes: obs.map((o) => ({ id: o.id, reference: o.reference, animalCount: o.animalCount, status: o.status, cerrada: !!o.canalCalienteCerradaAt })).sort((a, b) => a.reference - b.reference),
        avisos,
        bitacora: c.bitacora.filter((b) => !ocultos.has(b.userId)).length,
        adjuntos: c.adjuntos.length,
      };
    });
  }

  async detalle(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_GUIA);
    const [g] = await this.resumir(ctx, { id, plantId: ctx.plantId, deletedAt: null }, 1);
    if (!g) throw new NotFoundException('La guía no existe.');
    const [clientes, procedencias, proveedores, pies, vecinos] = await Promise.all([
      this.prisma.cliente.findMany({ where: { active: true }, orderBy: { concepto: 'asc' }, select: { concepto: true, nit: true } }),
      this.prisma.procedencia.findMany({ where: { active: true }, orderBy: { concepto: 'asc' }, select: { concepto: true, rspp: true, nit: true, code: true } }),
      this.prisma.proveedor.findMany({ where: { active: true }, orderBy: { concepto: 'asc' }, select: { concepto: true, nit: true, code: true } }),
      g.guia
        ? this.prisma.pesoEnPie.findMany({
            where: { plantId: ctx.plantId, deletedAt: null, guia: g.guia },
            orderBy: { reference: 'asc' },
            select: { id: true, reference: true, bpReference: true, corral: true, tipoAnimal: true, pesoTotalKg: true, tipoPesaje: true, createdAt: true, ordenBeneficioId: true, ordenSequence: true, repesajes: { select: { ronda: true, pesoAnteriorKg: true, pesoNuevoKg: true, mermaKg: true, createdAt: true } } },
          })
        : [],
      this.prisma.pesoCamion.findMany({ where: { plantId: ctx.plantId, deletedAt: null, reference: { in: [g.reference - 1, g.reference + 1] } }, select: { id: true, reference: true, guia: true } }),
    ]);
    const obIds = [...new Set(pies.map((p) => p.ordenBeneficioId).filter((x): x is string => !!x))];
    const ordenes = obIds.length ? await this.prisma.ordenBeneficio.findMany({ where: { id: { in: obIds } }, select: { id: true, reference: true, date: true, eventos: { select: { sequence: true, turnoDia: true, stunnedAt: true, pesoPielKg: true, canalPiezas: { select: { pesoKg: true } } } } } }) : [];
    const porOb = new Map(ordenes.map((o) => [o.id, o]));
    const fechas = ordenes.map((o) => o.date);
    const [basesSemana, basesDia] = fechas.length ? await Promise.all([consecutivoBasesSemana(this.prisma, ctx.plantId, fechas), consecutivoBasesDia(this.prisma, ctx.plantId, fechas)]) : [new Map<string, number>(), new Map<string, number>()];
    const animales = pies.map((p) => {
      const o = p.ordenBeneficioId ? porOb.get(p.ordenBeneficioId) : undefined;
      const e = o?.eventos.find((x) => x.sequence === p.ordenSequence);
      const canalKg = e ? e.canalPiezas.reduce((s, x) => s + Number(x.pesoKg), 0) : 0;
      return {
        pieId: p.id,
        referencia: p.reference,
        bp: p.bpReference,
        corral: p.corral,
        tipo: p.tipoAnimal,
        pesoKg: p.pesoTotalKg == null ? null : Number(p.pesoTotalKg),
        promediado: p.tipoPesaje === 'promediado',
        pesadoAt: p.createdAt.toISOString(),
        repesajes: p.repesajes.map((r) => ({ ronda: r.ronda, antes: Number(r.pesoAnteriorKg), despues: Number(r.pesoNuevoKg), merma: Number(r.mermaKg), at: r.createdAt.toISOString() })),
        ob: o?.reference ?? null,
        obId: o?.id ?? null,
        posicion: p.ordenSequence,
        codigo: o && p.ordenSequence != null ? codigoAnimal(o.date, (basesSemana.get(o.id) ?? 0) + p.ordenSequence) : null,
        turno: e && o ? turnoDiario({ turnoDia: e.turnoDia, sequence: e.sequence }, basesDia.get(o.id) ?? 0) : null,
        stunnedAt: e?.stunnedAt.toISOString() ?? null,
        pielKg: e?.pesoPielKg == null ? null : Number(e.pesoPielKg),
        canalKg: canalKg || null,
        estado: !o ? 'libre' : !e ? 'en_orden' : canalKg ? 'canal' : e.pesoPielKg != null ? 'piel' : 'box',
      };
    });
    return {
      ...g,
      animales,
      anterior: vecinos.find((v) => v.reference === g.reference - 1) ?? null,
      siguiente: vecinos.find((v) => v.reference === g.reference + 1) ?? null,
      opciones: {
        clientes: clientes.map((c) => ({ valor: c.concepto, etiqueta: c.nit ? `${c.nit} | ${c.concepto}` : c.concepto })),
        procedencias: procedencias.map((p) => ({ valor: p.concepto, etiqueta: `${p.rspp || p.nit || p.code} | ${p.concepto}` })),
        proveedores: proveedores.map((p) => ({ valor: p.concepto, etiqueta: `${p.nit || p.code} | ${p.concepto}` })),
      },
    };
  }

  async editar(ctx: AuthContext, id: string, dto: EditarGuiaDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_GUIA);
    return this.prisma.$transaction(async (tx) => {
      const g = await tx.pesoCamion.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null }, select: { id: true, guia: true, cliente: true, procedencia: true, proveedor: true, placa: true, conductor: true, cantidad: true, netoKg: true, pesoPromedioKg: true, referenciaLote: true, pieStatus: true, observaciones: true, guiaExpedicion: true, guiaVence: true } });
      if (!g) throw new NotFoundException('La guía no existe.');
      const cliente = dto.cliente?.trim();
      const procedencia = dto.procedencia?.trim();
      const proveedor = dto.proveedor?.trim();
      if (cliente && !(await tx.cliente.findUnique({ where: { concepto: cliente }, select: { id: true } }))) throw new BadRequestException('El cliente no existe en el catálogo.');
      if (procedencia && !(await tx.procedencia.findUnique({ where: { concepto: procedencia }, select: { id: true } }))) throw new BadRequestException('La procedencia no existe en el catálogo.');
      if (proveedor && !(await tx.proveedor.findUnique({ where: { concepto: proveedor }, select: { id: true } }))) throw new BadRequestException('El proveedor no existe en el catálogo.');
      if (dto.guiaExpedicion && dto.guiaVence && dto.guiaVence < dto.guiaExpedicion) throw new BadRequestException('La guía no puede vencer antes de expedirse.');

      const data: Prisma.PesoCamionUpdateInput = {};
      const cambios: string[] = [];
      const copia: Prisma.PesoEnPieUpdateManyMutationInput = {};
      const texto = (campo: 'cliente' | 'procedencia' | 'proveedor', v?: string) => {
        if (v && v !== g[campo]) {
          data[campo] = v;
          copia[campo] = v;
          cambios.push(`${campo} ${g[campo] ?? '—'} → ${v}`);
        }
      };
      texto('cliente', cliente);
      texto('procedencia', procedencia);
      texto('proveedor', proveedor);
      if (dto.placa !== undefined) {
        const v = dto.placa?.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || null;
        if (v !== g.placa) {
          data.placa = v;
          copia.placa = v;
          cambios.push(`placa ${g.placa ?? '—'} → ${v ?? '—'}`);
        }
      }
      if (dto.conductor !== undefined) {
        const v = dto.conductor?.trim().toUpperCase() || null;
        if (v !== g.conductor) {
          data.conductor = v;
          copia.conductor = v;
          cambios.push(`conductor ${g.conductor ?? '—'} → ${v ?? '—'}`);
        }
      }
      if (dto.cantidad !== undefined && dto.cantidad !== g.cantidad) {
        data.cantidad = dto.cantidad;
        cambios.push(`animales declarados ${g.cantidad ?? '—'} → ${dto.cantidad ?? '—'}`);
        // El promedio de la báscula camionera es neto ÷ animales declarados: se recalcula con la nueva cantidad.
        const neto = g.netoKg == null ? null : Number(g.netoKg);
        const promedio = neto != null && neto > 0 && dto.cantidad ? Math.round((neto / dto.cantidad) * 100) / 100 : null;
        const antes = g.pesoPromedioKg == null ? null : Number(g.pesoPromedioKg);
        if (promedio !== antes) {
          data.pesoPromedioKg = promedio;
          cambios.push(`promedio ${antes ?? '—'} → ${promedio ?? '—'} kg`);
        }
      }
      if (dto.referenciaLote !== undefined) {
        const v = dto.referenciaLote?.trim() || null;
        if (v !== g.referenciaLote) {
          data.referenciaLote = v;
          cambios.push(`referencia de lote ${g.referenciaLote ?? '—'} → ${v ?? '—'}`);
        }
      }
      if (dto.guiaExpedicion !== undefined && dto.guiaExpedicion !== iso(g.guiaExpedicion)) {
        data.guiaExpedicion = dto.guiaExpedicion ? plantDateOnly(dto.guiaExpedicion) : null;
        cambios.push(`expedición guía ${iso(g.guiaExpedicion) ?? '—'} → ${dto.guiaExpedicion ?? '—'}`);
      }
      if (dto.guiaVence !== undefined && dto.guiaVence !== iso(g.guiaVence)) {
        data.guiaVence = dto.guiaVence ? plantDateOnly(dto.guiaVence) : null;
        cambios.push(`vencimiento guía ${iso(g.guiaVence) ?? '—'} → ${dto.guiaVence ?? '—'}`);
      }
      if (dto.estado) {
        const nuevo = dto.estado === 'activo' ? PesoCamionStatus.abierta : PesoCamionStatus.cerrada;
        if (nuevo !== g.pieStatus) {
          data.pieStatus = nuevo;
          cambios.push(`estado ${g.pieStatus} → ${nuevo}`);
        }
      }
      if (dto.observaciones != null && (dto.observaciones.trim() || null) !== g.observaciones) {
        data.observaciones = dto.observaciones.trim() || null;
        cambios.push(`nota: ${g.observaciones ?? '—'} → ${data.observaciones ?? '—'}`);
      }
      if (!cambios.length) return { id: g.id, guia: g.guia, animalesActualizados: 0, cambios: [] as string[] };

      await tx.pesoCamion.update({ where: { id: g.id }, data });
      let animalesActualizados = 0;
      if (g.guia && Object.keys(copia).length) {
        const r = await tx.pesoEnPie.updateMany({ where: { plantId: ctx.plantId, deletedAt: null, guia: g.guia }, data: copia });
        animalesActualizados = r.count;
      }
      await tx.pesoCamionBitacora.create({ data: { pesoCamionId: g.id, accion: 'editada', detalle: cambios.join(' · '), motivo: dto.motivo?.trim() || null, userId: ctx.userId } });
      return { id: g.id, guia: g.guia, animalesActualizados, cambios };
    });
  }

  async bitacora(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_GUIA);
    const g = await this.prisma.pesoCamion.findFirst({ where: { id, plantId: ctx.plantId }, select: { id: true, createdAt: true, createdById: true } });
    if (!g) throw new NotFoundException('La guía no existe.');
    const lista = await this.prisma.pesoCamionBitacora.findMany({ where: { pesoCamionId: id }, orderBy: { createdAt: 'desc' } });
    const ids = [...new Set([g.createdById, ...lista.map((e) => e.userId)])];
    const usuarios = await this.prisma.appUser.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, role: true } });
    const nombre = new Map(usuarios.map((u) => [u.id, nombreVisible(u)]));
    const ocultos = idsFantasma(usuarios);
    const entradas = lista.filter((e) => !ocultos.has(e.userId)).map((e) => ({ id: e.id, accion: e.accion, detalle: e.detalle, motivo: e.motivo, usuario: nombre.get(e.userId) ?? '—', fecha: e.createdAt.toISOString() }));
    // La creación en Peso en Camión no tiene fila propia: se arma con los datos del registro.
    if (!ocultos.has(g.createdById)) entradas.push({ id: `creada-${g.id}`, accion: 'creada', detalle: 'Registrada en Peso en Camión', motivo: null, usuario: nombre.get(g.createdById) ?? '—', fecha: g.createdAt.toISOString() });
    return entradas;
  }

  /* ---------------------------------- Adjuntos ---------------------------------- */

  async adjuntos(ctx: AuthContext, id: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_GUIA);
    const lista = await this.prisma.pesoCamionAdjunto.findMany({ where: { pesoCamionId: id, deletedAt: null, pesoCamion: { plantId: ctx.plantId } }, orderBy: { createdAt: 'desc' } });
    const ids = [...new Set(lista.map((a) => a.userId))];
    const usuarios = ids.length ? await this.prisma.appUser.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, role: true } }) : [];
    const nombre = new Map(usuarios.map((u) => [u.id, nombreVisible(u)]));
    return lista.map((a) => ({ id: a.id, nombre: a.nombre, mime: a.mime, bytes: a.bytes, paginas: a.paginas, descripcion: a.descripcion, usuario: nombre.get(a.userId) ?? '—', fecha: a.createdAt.toISOString() }));
  }

  /** Guarda un PDF/imagen (base64) como adjunto de la guía. */
  async adjuntar(ctx: AuthContext, id: string, dto: AdjuntoGuiaDto) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_GUIA);
    const g = await this.prisma.pesoCamion.findFirst({ where: { id, plantId: ctx.plantId, deletedAt: null }, select: { id: true, guia: true, reference: true } });
    if (!g) throw new NotFoundException('La guía no existe.');
    const mime = dto.mime === 'application/pdf' || dto.mime === 'image/jpeg' || dto.mime === 'image/png' ? dto.mime : null;
    if (!mime) throw new BadRequestException('Solo se aceptan PDF, JPG o PNG.');
    const buffer = Buffer.from(dto.base64.replace(/^data:[^;]+;base64,/, ''), 'base64');
    if (!buffer.length) throw new BadRequestException('El archivo está vacío.');
    if (buffer.length > 15 * 1024 * 1024) throw new BadRequestException('El archivo supera 15 MB.');
    const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg';
    const carpeta = join(ADJUNTOS_DIR, 'guias', g.id);
    await mkdir(carpeta, { recursive: true });
    const archivo = `${randomUUID()}.${ext}`;
    await writeFile(join(carpeta, archivo), buffer);
    const nombre = (dto.nombre?.trim() || `guia-${g.guia ?? `BC${g.reference}`}.${ext}`).replace(/[^\w.\-]+/g, '_').slice(0, 120);
    const a = await this.prisma.pesoCamionAdjunto.create({ data: { pesoCamionId: g.id, nombre, mime, bytes: buffer.length, paginas: dto.paginas ?? null, ruta: join('guias', g.id, archivo), descripcion: dto.descripcion?.trim() || null, userId: ctx.userId } });
    await this.prisma.pesoCamionBitacora.create({ data: { pesoCamionId: g.id, accion: 'adjunto', detalle: `Adjuntado ${nombre} (${dto.paginas ? `${dto.paginas} pág. · ` : ''}${Math.round(buffer.length / 1024)} KB)`, userId: ctx.userId } });
    return { id: a.id, nombre: a.nombre, mime: a.mime, bytes: a.bytes, paginas: a.paginas };
  }

  async archivoAdjunto(ctx: AuthContext, adjuntoId: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_GUIA);
    const a = await this.prisma.pesoCamionAdjunto.findFirst({ where: { id: adjuntoId, deletedAt: null, pesoCamion: { plantId: ctx.plantId } } });
    if (!a) throw new NotFoundException('El adjunto no existe.');
    try {
      return { nombre: a.nombre, mime: a.mime, buffer: await readFile(join(ADJUNTOS_DIR, a.ruta)) };
    } catch {
      throw new NotFoundException('El archivo del adjunto no está en el servidor.');
    }
  }

  async eliminarAdjunto(ctx: AuthContext, adjuntoId: string, motivo?: string) {
    await asegurarModulo(this.prisma, ctx, MODULO_EDITAR_GUIA);
    const a = await this.prisma.pesoCamionAdjunto.findFirst({ where: { id: adjuntoId, deletedAt: null, pesoCamion: { plantId: ctx.plantId } } });
    if (!a) throw new NotFoundException('El adjunto no existe.');
    await this.prisma.pesoCamionAdjunto.update({ where: { id: a.id }, data: { deletedAt: new Date() } });
    await this.prisma.pesoCamionBitacora.create({ data: { pesoCamionId: a.pesoCamionId, accion: 'adjunto_eliminado', detalle: `Eliminado el adjunto ${a.nombre}`, motivo: motivo?.trim() || null, userId: ctx.userId } });
    unlink(join(ADJUNTOS_DIR, a.ruta)).catch(() => undefined);
    return { ok: true };
  }
}
