import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CategoriasService, CrearCategoriaDto, EditarCategoriaDto } from './categorias.service';

/** Configuración → 12. Categorías de producto: listar, registrar, editar, eliminar/inactivar. */
@UseGuards(JwtAuthGuard)
@Controller('configuracion/categorias')
export class CategoriasController {
  constructor(private readonly service: CategoriasService) {}

  @Get()
  listar(@CurrentUser() user: AuthContext) {
    return this.service.listar(user);
  }

  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearCategoriaDto) {
    return this.service.crear(user, dto);
  }

  @Patch(':id')
  editar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarCategoriaDto) {
    return this.service.editar(user, id, dto);
  }

  @Delete(':id')
  eliminar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.eliminar(user, id);
  }
}

@Module({ controllers: [CategoriasController], providers: [CategoriasService] })
export class CategoriasModule {}
