import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CanalCalienteEdicionService } from './canal-caliente-edicion.service';
import { EditarCanalCalienteDto, EditarGuiaDto } from './dto/edicion.dto';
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

  @Get('guias/:id')
  guia(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.guias.detalle(user, id);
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
