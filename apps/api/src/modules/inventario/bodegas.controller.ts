import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BodegasService, CrearBodegaDto, EditarBodegaDto } from './bodegas.service';

/** 08B Inventario → 01.8 Bodegas: bodegas por cliente; crear y editar (nombre, estado). */
@UseGuards(JwtAuthGuard)
@Controller('inventario/bodegas')
export class BodegasController {
  constructor(private readonly service: BodegasService) {}

  @Get()
  listar(@CurrentUser() user: AuthContext, @Query('cliente') cliente?: string) {
    return this.service.listar(user, cliente || undefined);
  }

  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearBodegaDto) {
    return this.service.crear(user, dto);
  }

  @Patch(':id')
  editar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarBodegaDto) {
    return this.service.editar(user, id, dto);
  }
}
