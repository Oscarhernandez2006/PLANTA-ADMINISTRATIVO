import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AgregarOrdenesDto, ConfigDto, ConfigProveedorDto, CrearLiquidacionDto, EditarLiquidacionDto, MotivoDto, SiesaDto } from './dto';
import { LiquidacionesService } from './liquidaciones.service';

/** 08C. Liquidaciones: liquidación de la compra del ganado propio por órdenes de beneficio. */
@UseGuards(JwtAuthGuard)
@Controller('liquidaciones')
export class LiquidacionesController {
  constructor(private readonly service: LiquidacionesService) {}

  @Get('bandeja')
  bandeja(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    return this.service.bandeja(user, desde || undefined, hasta || undefined);
  }

  @Get('config')
  verConfig(@CurrentUser() user: AuthContext) {
    return this.service.verConfig(user);
  }

  @Put('config')
  guardarConfig(@CurrentUser() user: AuthContext, @Body() dto: ConfigDto) {
    return this.service.guardarConfig(user, dto);
  }

  @Get('config/proveedores')
  configProveedores(@CurrentUser() user: AuthContext) {
    return this.service.configProveedores(user);
  }

  @Get('config/proveedor')
  verConfigProveedor(@CurrentUser() user: AuthContext, @Query('nombre') nombre: string) {
    return this.service.verConfigProveedor(user, nombre);
  }

  @Put('config/proveedor')
  guardarConfigProveedor(@CurrentUser() user: AuthContext, @Body() dto: ConfigProveedorDto) {
    return this.service.guardarConfigProveedor(user, dto);
  }

  @Get()
  listar(@CurrentUser() user: AuthContext, @Query('estado') estado?: string) {
    return this.service.listar(user, estado || undefined);
  }

  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearLiquidacionDto) {
    return this.service.crear(user, dto);
  }

  @Get(':id')
  detalle(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detalle(user, id);
  }

  @Get(':id/canal')
  hojaCanal(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.hojaCanal(user, id);
  }

  @Patch(':id')
  editar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarLiquidacionDto) {
    return this.service.editar(user, id, dto);
  }

  @Post(':id/ordenes')
  agregarOrdenes(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AgregarOrdenesDto) {
    return this.service.agregarOrdenes(user, id, dto);
  }

  @Delete(':id/ordenes/:loteId')
  quitarOrden(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Param('loteId', ParseUUIDPipe) loteId: string) {
    return this.service.quitarOrden(user, id, loteId);
  }

  @Post(':id/liquidar')
  liquidar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.liquidar(user, id);
  }

  @Post(':id/reabrir')
  reabrir(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MotivoDto) {
    return this.service.reabrir(user, id, dto);
  }

  @Get(':id/siesa')
  previaSiesa(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.previaSiesa(user, id);
  }

  @Post(':id/siesa')
  siesa(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SiesaDto) {
    return this.service.siesa(user, id, dto);
  }

  @Delete(':id')
  eliminar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MotivoDto) {
    return this.service.eliminar(user, id, dto);
  }
}
