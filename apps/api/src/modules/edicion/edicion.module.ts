import { Module } from '@nestjs/common';
import { CanalCalienteEdicionService } from './canal-caliente-edicion.service';
import { EdicionController } from './edicion.controller';
import { GuiasService } from './guias.service';

/** Editar guía y Editar información canal caliente (02. Recibo de materia prima). */
@Module({
  controllers: [EdicionController],
  providers: [GuiasService, CanalCalienteEdicionService],
})
export class EdicionModule {}
