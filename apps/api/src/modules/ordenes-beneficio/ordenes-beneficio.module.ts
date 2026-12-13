import { Module } from '@nestjs/common';
import { OrdenesBeneficioController } from './ordenes-beneficio.controller';
import { MoverAnimalesService } from './mover-animales.service';
import { OrdenesBeneficioService } from './ordenes-beneficio.service';
import { RegistrarObService } from './registrar-ob.service';

/** 02.1 Registrar: apertura de órdenes de beneficio (OB). */
@Module({
  controllers: [OrdenesBeneficioController],
  providers: [OrdenesBeneficioService, MoverAnimalesService, RegistrarObService],
})
export class OrdenesBeneficioModule {}
