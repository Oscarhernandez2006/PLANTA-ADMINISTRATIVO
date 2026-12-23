import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { HealthController } from './health/health.controller';
import { AuthModule } from './modules/auth/auth.module';
import { PermisosModule } from './modules/permisos/permisos.module';
import { UsuariosModule } from './modules/usuarios/usuarios.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { InformesModule } from './modules/informes/informes.module';
import { OrdenesBeneficioModule } from './modules/ordenes-beneficio/ordenes-beneficio.module';
import { EdicionModule } from './modules/edicion/edicion.module';
import { ProduccionModule } from './modules/produccion/produccion.module';
import { LogisticaModule } from './modules/logistica/logistica.module';
import { EmbalajeModule } from './modules/embalaje/embalaje.module';
import { DespachoModule } from './modules/despacho/despacho.module';
import { CargueExistenciasModule } from './modules/cargue-existencias/cargue-existencias.module';
import { InventarioModule } from './modules/inventario/inventario.module';
import { LiquidacionesModule } from './modules/liquidaciones/liquidaciones.module';
import { ClientesModule } from './modules/clientes/clientes.module';
import { CategoriasModule } from './modules/categorias/categorias.controller';
import { ProductosModule } from './modules/categorias/productos.controller';
import { ClienteProductoModule } from './modules/categorias/cliente-producto.controller';

// Base del administrativo (SIGPRO Web). Los módulos de consulta, órdenes, informes,
// talleres, etc. se agregan aquí a medida que se migran desde PLANTA.
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../../.env', '.env'],
    }),
    PrismaModule,
    AuthModule,
    PermisosModule,
    UsuariosModule,
    // Tablero de inicio: resumen de la jornada por proceso.
    DashboardModule,
    // 02. Recibo de materia prima → informes.
    InformesModule,
    // 02.1 Registrar → órdenes de beneficio.
    OrdenesBeneficioModule,
    // Editar guía y Editar información canal caliente.
    EdicionModule,
    // 04. Orden de producción: preparación de tiendas.
    ProduccionModule,
    LogisticaModule,
    EmbalajeModule,
    DespachoModule,
    CargueExistenciasModule,
    InventarioModule,
    // 08C. Liquidaciones de ganado.
    LiquidacionesModule,
    ClientesModule,
    CategoriasModule,
    ProductosModule,
    ClienteProductoModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
