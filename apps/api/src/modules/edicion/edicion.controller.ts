import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CanalCalienteEdicionService } from './canal-caliente-edicion.service';
import { AdjuntoGuiaDto, EditarCanalCalienteDto, EditarGuiaDto } from './dto/edicion.dto';
import { GuiasService } from './guias.service';

/** Ediciones del administrativo: guías de movilización y canales de una OB. */
@UseGuards(JwtAuthGuard)
@Controller('edicion')
export class EdicionController {
  constructor(
    private readonly guias: GuiasService,
    private readonly canal: CanalCalienteEdicionService,
  ) {}

  /** Editar guía: guías de Peso en Camión entre `desde` y `hasta`. */
  @Get('guias')
  listarGuias(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    return this.guias.listar(user, desde, hasta);
  }

  /** Id de la guía por su número (para abrir /editar-guia?guia=…). */
  @Get('guias/por-numero/:guia')
  guiaPorNumero(@CurrentUser() user: AuthContext, @Param('guia') guia: string) {
    return this.guias.porNumero(user, guia);
  }

  /** Archivo de un adjunto (PDF/imagen), con sesión. */
  @Get('guias/adjuntos/:adjuntoId/archivo')
  async archivoAdjunto(@CurrentUser() user: AuthContext, @Param('adjuntoId', ParseUUIDPipe) adjuntoId: string, @Res() res: Response) {
    const a = await this.guias.archivoAdjunto(user, adjuntoId);
    res.setHeader('Content-Type', a.mime);
    res.setHeader('Content-Disposition', `inline; filename="${a.nombre}"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(a.buffer);
  }

  @Delete('guias/adjuntos/:adjuntoId')
  eliminarAdjunto(@CurrentUser() user: AuthContext, @Param('adjuntoId', ParseUUIDPipe) adjuntoId: string, @Body() body: { motivo?: string }) {
    return this.guias.eliminarAdjunto(user, adjuntoId, body?.motivo);
  }

  @Get('guias/:id')
  guia(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.guias.detalle(user, id);
  }

  @Get('guias/:id/bitacora')
  bitacoraGuia(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.guias.bitacora(user, id);
  }

  @Get('guias/:id/adjuntos')
  adjuntosGuia(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.guias.adjuntos(user, id);
  }

  /** Adjunta la guía escaneada (PDF/imagen en base64). */
  @Post('guias/:id/adjuntos')
  adjuntarGuia(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AdjuntoGuiaDto) {
    return this.guias.adjuntar(user, id, dto);
  }

  @Patch('guias/:id')
  editarGuia(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarGuiaDto) {
    return this.guias.editar(user, id, dto);
  }

  /** Editar información canal caliente: canales de una OB con sus campos editables. */
  @Get('canal-caliente/:id')
  canalCaliente(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.canal.detalle(user, id);
  }

  @Patch('canal-caliente/:id')
  editarCanalCaliente(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarCanalCalienteDto) {
    return this.canal.editar(user, id, dto);
  }
}
