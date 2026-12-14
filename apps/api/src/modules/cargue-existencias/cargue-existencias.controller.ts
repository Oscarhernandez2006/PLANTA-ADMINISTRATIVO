import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CrearCargueDto, ValidarCargueDto } from './cargue-existencias.dto';
import { CargueExistenciasService } from './cargue-existencias.service';

/** 02. Recibo de materia prima → Cargue de existencias canales. */
@UseGuards(JwtAuthGuard)
@Controller('recibo-materia-prima/cargue-existencias')
export class CargueExistenciasController {
  constructor(private readonly service: CargueExistenciasService) {}

  @Get('opciones')
  opciones(@CurrentUser() user: AuthContext) {
    return this.service.opciones(user);
  }

  @Post('validar')
  validar(@CurrentUser() user: AuthContext, @Body() dto: ValidarCargueDto) {
    return this.service.enInventario(user, dto.barcodes);
  }

  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearCargueDto) {
    return this.service.crear(user, dto);
  }

  @Get()
  listar(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    return this.service.listar(user, desde, hasta);
  }

  @Get(':id')
  detalle(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detalle(user, id);
  }

  @Get(':id/excel')
  async excel(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { buffer, nombre } = await this.service.archivo(user, id, 'excel');
    res.setHeader('Content-Type', 'application/vnd.ms-excel');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(nombre)}"`);
    res.send(buffer);
  }

  @Get(':id/pdf')
  async pdf(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { buffer, nombre } = await this.service.archivo(user, id, 'pdf');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(nombre)}"`);
    res.send(buffer);
  }
}
