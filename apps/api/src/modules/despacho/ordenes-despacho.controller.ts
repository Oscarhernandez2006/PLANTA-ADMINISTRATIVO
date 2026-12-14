import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AnularOrdenDespachoDto, CerrarOrdenDespachoDto, CrearGuiaTransporteDto, CrearLoteOrdenesDespachoDto, CrearOrdenDespachoDto, EditarOrdenDespachoDto, EliminarGuiaTransporteDto, LoteOrdenesDespachoDto } from './dto/despacho.dto';
import { GuiasTransporteService } from './guias-transporte.service';
import { MODULO_DESPACHO_EDITAR, OrdenesDespachoService } from './ordenes-despacho.service';

/** 08A Despacho → 08.1 Listar / 08.2 Registrar / 08.3 Editar información (órdenes de despacho DC). */
@UseGuards(JwtAuthGuard)
@Controller('despacho/ordenes')
export class OrdenesDespachoController {
  constructor(private readonly service: OrdenesDespachoService, private readonly guias: GuiasTransporteService) {}

  /** Listar: DC por rango de fecha de proceso, cliente y tipo (caliente | frio | posta). */
  @Get()
  listar(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string, @Query('tipo') tipo?: string) {
    return this.service.listar(user, desde, hasta, cliente, tipo);
  }

  /** Registrar: clientes activos con sus tiendas, próximo DC No. y fecha de hoy. */
  @Get('candidatos')
  candidatos(@CurrentUser() user: AuthContext) {
    return this.service.candidatos(user);
  }

  /** Registrar 2.0: contexto del cliente (abiertas, última, inventario, sin guía) y lo registrado hoy. */
  @Get('contexto')
  contexto(@CurrentUser() user: AuthContext, @Query('clienteId', ParseUUIDPipe) clienteId: string, @Query('tipo') tipo?: string) {
    return this.service.contexto(user, clienteId, tipo);
  }

  @Get('hoy')
  registradasHoy(@CurrentUser() user: AuthContext) {
    return this.service.registradasHoy(user);
  }

  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearOrdenDespachoDto) {
    return this.service.crear(user, dto);
  }

  /** Registrar en lote: una DC de posta por tienda. */
  @Post('lote')
  crearLote(@CurrentUser() user: AuthContext, @Body() dto: CrearLoteOrdenesDespachoDto) {
    return this.service.crearLote(user, dto);
  }

  /** Editar información: misma lista con permiso de editar, la DC con sus opciones y el guardado. */
  @Get('editar')
  listarParaEditar(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string, @Query('tipo') tipo?: string) {
    return this.service.listar(user, desde, hasta, cliente, tipo, MODULO_DESPACHO_EDITAR);
  }

  @Get('editar/:id')
  paraEditar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.paraEditar(user, id);
  }

  /** Editar 2.0: cerrar / anular en lote (antes de 'editar/:id' para que no choque con el UUID). */
  @Post('editar/cerrar-lote')
  cerrarLote(@CurrentUser() user: AuthContext, @Body() dto: LoteOrdenesDespachoDto) {
    return this.service.lote(user, 'cerrar', dto);
  }

  @Post('editar/anular-lote')
  anularLote(@CurrentUser() user: AuthContext, @Body() dto: LoteOrdenesDespachoDto) {
    return this.service.lote(user, 'anular', dto);
  }

  @Patch('editar/:id')
  editar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarOrdenDespachoDto) {
    return this.service.editar(user, id, dto);
  }

  @Post('editar/:id/anular')
  anular(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AnularOrdenDespachoDto) {
    return this.service.anular(user, id, dto);
  }

  @Post('editar/:id/cerrar')
  cerrar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CerrarOrdenDespachoDto) {
    return this.service.cerrar(user, id, dto);
  }

  @Get(':id/remision-canales')
  remisionCanales(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.guias.documentoRemisionCanales(user, id);
  }

  @Get(':id')
  detalle(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detalle(user, id);
  }
}

/** 08A Despacho → Guías de transporte (guía de movilización del camión). */
@UseGuards(JwtAuthGuard)
@Controller('despacho/guias-transporte')
export class GuiasTransporteController {
  constructor(private readonly service: GuiasTransporteService) {}

  @Get()
  listar(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('buscar') buscar?: string) {
    return this.service.listar(user, desde, hasta, buscar);
  }

  /** Agregar: próximo código del año, tipos de vehículo usados y órdenes alistadas sin guía. */
  @Get('candidatos')
  candidatos(@CurrentUser() user: AuthContext) {
    return this.service.candidatos(user);
  }

  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearGuiaTransporteDto) {
    return this.service.crear(user, dto);
  }

  /** Imprimir: los datos de la guía de movilización (una hoja por remisión). */
  @Get(':id/documento')
  documento(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.documento(user, id);
  }

  @Get(':id')
  una(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.una(user, id);
  }

  /** Eliminar (con PIN de supervisor): la guía queda marcada y sus remisiones quedan sin guía. */
  @Delete(':id')
  eliminar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EliminarGuiaTransporteDto) {
    return this.service.eliminar(user, id, dto.pin);
  }
}
