import { Body, Controller, Delete, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AnularOrdenProduccionDto, AsignarTiendaDto, CerrarLoteOrdenesDto, CrearLoteOrdenesDto, CrearOrdenProduccionDto, EditarOrdenProduccionDto } from './dto/produccion.dto';
import { PreparacionService } from './preparacion.service';
import { MODULO_EDITAR_OP, OrdenesProduccionService } from './ordenes-produccion.service';

@UseGuards(JwtAuthGuard)
@Controller('ordenes-produccion')
export class ProduccionController {
  constructor(
    private readonly preparacion: PreparacionService,
    private readonly ordenes: OrdenesProduccionService,
  ) {}

  /** 04.1 Listar: OP (desposte) y OC (acondicionamiento) juntas, por fecha de proceso. */
  @Get()
  listar(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('servicio') servicio?: string, @Query('cliente') cliente?: string) {
    return this.ordenes.listar(user, desde, hasta, servicio, cliente);
  }

  /** 04.2 Registrar: OD/OT con las que se puede abrir una orden y los próximos números. */
  @Get('candidatos')
  candidatos(@CurrentUser() user: AuthContext) {
    return this.ordenes.candidatos(user);
  }

  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearOrdenProduccionDto) {
    return this.ordenes.crear(user, dto);
  }

  /** Registrar 2.0: contexto del cliente (canales en cava, postas, órdenes de hoy, últimas, avisos). */
  @Get('contexto/:clienteId')
  contexto(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string, @Query('servicio') servicio?: string) {
    return this.ordenes.contexto(user, clienteId, servicio);
  }

  /** Registrar 2.0: varias órdenes de una vez. */
  @Post('lote')
  crearLote(@CurrentUser() user: AuthContext, @Body() dto: CrearLoteOrdenesDto) {
    return this.ordenes.crearLote(user, dto.items);
  }

  /** 04.5 Editar información: la misma lista (con permiso de editar), la orden con sus opciones y el guardado. */
  @Get('editar')
  listarParaEditar(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('servicio') servicio?: string, @Query('cliente') cliente?: string) {
    return this.ordenes.listar(user, desde, hasta, servicio, cliente, MODULO_EDITAR_OP);
  }

  @Get('editar/:servicio/:id')
  paraEditar(@CurrentUser() user: AuthContext, @Param('servicio') servicio: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.ordenes.paraEditar(user, servicio, id);
  }

  @Patch('editar/:servicio/:id')
  editar(@CurrentUser() user: AuthContext, @Param('servicio') servicio: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarOrdenProduccionDto) {
    return this.ordenes.editar(user, servicio, id, dto);
  }

  /** Editar 2.0: anular una orden sin etiquetas (motivo obligatorio). */
  @Post('editar/:servicio/:id/anular')
  anular(@CurrentUser() user: AuthContext, @Param('servicio') servicio: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AnularOrdenProduccionDto) {
    return this.ordenes.anular(user, servicio, id, dto.motivo);
  }

  /** Editar 2.0: cierre en lote desde la lista. */
  @Post('editar/cerrar-lote')
  cerrarLote(@CurrentUser() user: AuthContext, @Body() dto: CerrarLoteOrdenesDto) {
    return this.ordenes.cerrarLote(user, dto.items, dto.cerrarCanastillas ?? false, dto.motivo);
  }

  /** Ficha de una orden: servicio = desposte | acondicionamiento. */
  @Get('ficha/:servicio/:id')
  ficha(@CurrentUser() user: AuthContext, @Param('servicio') servicio: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.ordenes.detalle(user, servicio, id);
  }

  /** Id por servicio y número (para /listar?op=11 u ?oc=16). */
  @Get('por-numero/:servicio/:numero')
  porNumero(@CurrentUser() user: AuthContext, @Param('servicio') servicio: string, @Param('numero', ParseIntPipe) numero: number) {
    return this.ordenes.porNumero(user, servicio, numero);
  }

  /** Preparación de la OP: canales por repartir y lo asignado a cada tienda. */
  @Get(':id/preparacion')
  verPreparacion(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.preparacion.preparacion(user, id);
  }

  @Post(':id/preparacion')
  asignar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AsignarTiendaDto) {
    return this.preparacion.asignarTienda(user, id, dto);
  }

  /** Quita una tienda del reparto; `moverA` = tienda del reparto a la que pasan sus etiquetas ya impresas. */
  @Delete(':id/preparacion/:filaId')
  quitar(
    @CurrentUser() user: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('filaId', ParseUUIDPipe) filaId: string,
    @Query('moverA', new ParseUUIDPipe({ optional: true })) moverA?: string,
  ) {
    return this.preparacion.quitarTienda(user, id, filaId, moverA);
  }
}
