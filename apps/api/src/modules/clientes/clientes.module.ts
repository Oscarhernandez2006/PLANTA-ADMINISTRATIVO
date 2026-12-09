import { Module } from '@nestjs/common';
import { ClientesController } from './clientes.controller';
import { ClientesService } from './clientes.service';

/** Configuración → 10. Proveedores / Clientes (clientes, tiendas, puntos de envío). */
@Module({
  controllers: [ClientesController],
  providers: [ClientesService],
})
export class ClientesModule {}
