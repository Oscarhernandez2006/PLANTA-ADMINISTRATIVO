import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { InformesService } from './informes.service';
import { TrazabilidadService } from './trazabilidad.service';
import { InformeAcondicionamientoService } from './informe-acondicionamiento.service';
import { ConsolidadoHistoricoService } from './consolidado-historico.service';
import { InformeDesposteService } from './informe-desposte.service';
import { EditarHistoricoDto } from './consolidado-historico.dto';

@UseGuards(JwtAuthGuard)
@Controller('informes')
export class InformesController {
  constructor(
    private readonly service: InformesService,
    private readonly trazabilidad: TrazabilidadService,
    private readonly acond: InformeAcondicionamientoService,
    private readonly consolidado: ConsolidadoHistoricoService,
    private readonly desposteSvc: InformeDesposteService,
  ) {}

  /** 02.0 Informe sacrificio: órdenes de beneficio entre `desde` y `hasta` (YYYY-MM-DD), opcionalmente de un cliente. */
  @Get('sacrificio')
  sacrificio(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.service.sacrificio(user, desde, hasta, cliente);
  }

  /** Detalle por animal de una orden de beneficio. */
  @Get('sacrificio/:ob')
  sacrificioDetalle(@CurrentUser() user: AuthContext, @Param('ob') ob: string) {
    return this.service.sacrificioDetalle(user, ob);
  }

  /** 02.0 Informe consolidado histórico: lotes del histórico de beneficio entre `desde` y `hasta`, con filtros por firmador, proveedor, cliente y municipio. */
  @Get('consolidado-historico')
  consolidadoHistorico(
    @CurrentUser() user: AuthContext,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('firmador') firmador?: string,
    @Query('proveedor') proveedor?: string,
    @Query('cliente') cliente?: string,
    @Query('municipio') municipio?: string,
  ) {
    return this.consolidado.informe(user, desde, hasta, { firmador, proveedor, cliente, municipio });
  }

  /** Historial de correcciones de un lote del histórico. */
  @Get('consolidado-historico/:id/ediciones')
  consolidadoEdiciones(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.consolidado.ediciones(user, id);
  }

  /** Corrige un lote del histórico (acción "editar" del módulo); cada cambio queda en el historial. */
  @Patch('consolidado-historico/:id')
  consolidadoEditar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarHistoricoDto) {
    return this.consolidado.editar(user, id, dto);
  }

  /** Consultar por número de animal: código AASSTTTT → trazabilidad completa del animal. */
  @Get('animal/:codigo')
  animal(@CurrentUser() user: AuthContext, @Param('codigo') codigo: string) {
    return this.trazabilidad.animal(user, codigo);
  }

  /** Buscador 2.0: código, precinto, OB-posición, OB Tturno, OB, guía o BP → animal o lista. */
  @Get('animal-buscar')
  animalBuscar(@CurrentUser() user: AuthContext, @Query('q') q: string) {
    return this.trazabilidad.buscar(user, q ?? '');
  }

  /** Consulta por lote: varios códigos/precintos → una fila por animal. */
  @Post('animal-lote')
  animalLote(@CurrentUser() user: AuthContext, @Body() body: { codigos?: string[] }) {
    return this.trazabilidad.lote(user, Array.isArray(body?.codigos) ? body.codigos.map(String) : []);
  }

  /** Enlace público (30 días) de la trazabilidad de un animal. */
  @Post('animal/:codigo/enlace')
  animalEnlace(@CurrentUser() user: AuthContext, @Param('codigo') codigo: string) {
    return this.trazabilidad.enlace(user, codigo);
  }

  /** 01.6 Informe desposte: órdenes de producción entre `desde` y `hasta`, opcionalmente de un cliente. */
  @Get('desposte')
  desposte(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.desposteSvc.lista(user, desde, hasta, cliente);
  }

  /** Consolidado del periodo por cliente y producto (2.0). */
  @Get('desposte/consolidado')
  desposteConsolidado(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.desposteSvc.consolidado(user, desde, hasta, cliente);
  }

  /** Id de la OP por número (para /informe-desposte?op=11). */
  @Get('desposte/por-numero/:op')
  despostePorNumero(@CurrentUser() user: AuthContext, @Param('op', ParseIntPipe) op: number) {
    return this.desposteSvc.porNumero(user, op);
  }

  /** Informe de producción 2.0 de una OP. */
  @Get('desposte/:id')
  desposteDetalle(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.desposteSvc.detalle(user, id);
  }

  /** Informe detallado de embalaje de una OP: una fila por etiqueta impresa. */
  @Get('desposte/:id/embalaje')
  desposteEmbalaje(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.desposteEmbalaje(user, id);
  }

  /** 01.6 Informe acondicionamiento: órdenes de acondicionamiento (OC) con su OT, mismas formas que el desposte. */
  @Get('acondicionamiento')
  acondicionamiento(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.acond.lista(user, desde, hasta, cliente);
  }

  @Get('acondicionamiento/consolidado')
  acondicionamientoConsolidado(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.acond.consolidado(user, desde, hasta, cliente);
  }

  @Get('acondicionamiento/por-numero/:oc')
  acondicionamientoPorNumero(@CurrentUser() user: AuthContext, @Param('oc', ParseIntPipe) oc: number) {
    return this.acond.porNumero(user, oc);
  }

  @Get('acondicionamiento/:id')
  acondicionamientoDetalle(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.acond.detalle(user, id);
  }

  @Get('acondicionamiento/:id/embalaje')
  acondicionamientoEmbalaje(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.acond.embalaje(user, id);
  }
}

/** Trazabilidad pública: la ve el cliente con el enlace firmado, sin iniciar sesión. */
@Controller('publico')
export class TrazabilidadPublicaController {
  constructor(private readonly trazabilidad: TrazabilidadService) {}

  @Get('trazabilidad/:token')
  publica(@Param('token') token: string) {
    return this.trazabilidad.publica(token);
  }
}