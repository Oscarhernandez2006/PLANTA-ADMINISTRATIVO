import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CrearOrdenBeneficioDto, EditarOrdenBeneficioDto, MoverAnimalesDto } from './dto/orden-beneficio.dto';
import { MoverAnimalesService } from './mover-animales.service';
import { OrdenesBeneficioService } from './ordenes-beneficio.service';

@UseGuards(JwtAuthGuard)
@Controller('ordenes-beneficio')
export class OrdenesBeneficioController {
  constructor(
    private readonly service: OrdenesBeneficioService,
    private readonly mover: MoverAnimalesService,
  ) {}

  /** 02.2 Editar: órdenes entre `desde` y `hasta` (YYYY-MM-DD). */
  @Get()
  listar(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('para') para?: string) {
    return this.service.listar(user, desde, hasta, para === 'mover' ? 'mover' : para === 'canal' ? 'canal' : 'editar');
  }

  /** Clientes y guías con animales disponibles para abrir órdenes. */
  @Get('candidatos')
  candidatos(@CurrentUser() user: AuthContext) {
    return this.service.candidatos(user);
  }

  /** Próximo consecutivo OB y fecha de planta. */
  @Get('siguiente')
  siguiente(@CurrentUser() user: AuthContext) {
    return this.service.siguiente(user);
  }

  /** Una orden con sus opciones de cliente/guía. */
  @Get(':id')
  detalle(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detalle(user, id);
  }

  /** Mover animales: animales de la orden (movibles o no) y órdenes que pueden recibirlos. */
  @Get(':id/mover')
  opcionesMover(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.mover.opciones(user, id);
  }

  /** Mover animales a otra orden. */
  @Post(':id/mover')
  moverAnimales(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MoverAnimalesDto) {
    return this.mover.mover(user, id, dto);
  }

  /** 02.1 Registrar: abre una orden de beneficio. */
  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearOrdenBeneficioDto) {
    return this.service.crear(user, dto);
  }

  /** 02.2 Editar: cambia cliente, guía o estado. */
  @Patch(':id')
  editar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarOrdenBeneficioDto) {
    return this.service.editar(user, id, dto);
  }
}
