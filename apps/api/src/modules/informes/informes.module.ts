import { Module } from '@nestjs/common';
import { InformesController } from './informes.controller';
import { InformesService } from './informes.service';
import { TrazabilidadService } from './trazabilidad.service';
import { InformeAcondicionamientoService } from './informe-acondicionamiento.service';

/** Informes del administrativo (02.0 Informe sacrificio, …). */
@Module({
  controllers: [InformesController],
  providers: [InformesService, TrazabilidadService, InformeAcondicionamientoService],
})
export class InformesModule {}
