import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BodegaPredeterminadaDto, CrearClienteDto, CrearPuntoEnvioDto, CrearTiendaDto, EditarClienteDto, EditarPuntoEnvioDto, EditarTiendaDto } from './clientes.dto';
import { ClientesService } from './clientes.service';

/** Configuración → 10. Proveedores / Clientes: clientes, tiendas y puntos de envío. */
@UseGuards(JwtAuthGuard)
@Controller('configuracion/clientes')
export class ClientesController {
  constructor(private readonly service: ClientesService) {}

  /* Tiendas y puntos de envío van antes de ':id' para que no los capture la ficha. */

  @Get('tiendas')
  tiendas(@CurrentUser() user: AuthContext, @Query('cliente') cliente?: string) {
    return this.service.tiendas(user, cliente || undefined);
  }

  @Get('tiendas/siguiente-codigo')
  siguienteCodigoTienda(@CurrentUser() user: AuthContext, @Query('cliente', ParseUUIDPipe) cliente: string) {
    return this.service.siguienteCodigoTienda(user, cliente);
  }

  @Post('tiendas')
  crearTienda(@CurrentUser() user: AuthContext, @Body() dto: CrearTiendaDto) {
    return this.service.crearTienda(user, dto);
  }

  @Patch('tiendas/:id')
  editarTienda(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarTiendaDto) {
    return this.service.editarTienda(user, id, dto);
  }

  @Delete('tiendas/:id')
  eliminarTienda(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.eliminarTienda(user, id);
  }

  @Get('puntos-envio')
  puntosEnvio(@CurrentUser() user: AuthContext, @Query('cliente') cliente?: string) {
    return this.service.puntosEnvio(user, cliente || undefined);
  }

  @Post('puntos-envio')
  crearPuntoEnvio(@CurrentUser() user: AuthContext, @Body() dto: CrearPuntoEnvioDto) {
    return this.service.crearPuntoEnvio(user, dto);
  }

  @Patch('puntos-envio/:id')
  editarPuntoEnvio(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarPuntoEnvioDto) {
    return this.service.editarPuntoEnvio(user, id, dto);
  }

  @Delete('puntos-envio/:id')
  eliminarPuntoEnvio(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.eliminarPuntoEnvio(user, id);
  }

  @Get()
  listar(@CurrentUser() user: AuthContext) {
    return this.service.listar(user);
  }

  @Get(':id')
  ficha(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.ficha(user, id);
  }

  /** Marca o desmarca la bodega predeterminada del cliente (sale escogida en Canal caliente y el etiquetado). */
  @Patch(':id/bodegas/:bodegaId/predeterminada')
  bodegaPredeterminada(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Param('bodegaId', ParseUUIDPipe) bodegaId: string, @Body() dto: BodegaPredeterminadaDto) {
    return this.service.bodegaPredeterminada(user, id, bodegaId, dto.predeterminada);
  }

  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearClienteDto) {
    return this.service.crear(user, dto);
  }

  @Patch(':id')
  editar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarClienteDto) {
    return this.service.editar(user, id, dto);
  }

  @Delete(':id')
  eliminar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.eliminar(user, id);
  }
}
