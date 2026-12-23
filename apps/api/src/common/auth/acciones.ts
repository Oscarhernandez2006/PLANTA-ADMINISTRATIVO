import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from './auth-context';

/**
 * Acciones dentro de un módulo (Configuración → Permisos). Tener el módulo da
 * todas sus acciones; las que se le quitan a un usuario se guardan en
 * `AppUser.modulos` como `-<ruta>:<accion>` (ej. `-/canal-caliente:editar`).
 */
export type Accion = 'editar' | 'eliminar' | 'deshacer' | 'cerrar' | 'anular' | 'reabrir' | 'lote' | 'programar' | 'siesa';

const VERBO: Record<Accion, string> = {
  editar: 'editar',
  eliminar: 'eliminar',
  deshacer: 'deshacer',
  cerrar: 'cerrar',
  anular: 'anular',
  reabrir: 'reabrir',
  lote: 'registrar en lote',
  programar: 'programar para otra fecha',
  siesa: 'cargar a SIESA',
};

export const accionDenegada = (modulo: string, accion: string) => `-${modulo}:${accion}`;

/** Lanza 403 si al usuario le quitaron esa acción del módulo. */
export async function asegurarAccion(prisma: PrismaService, ctx: AuthContext, modulo: string, accion: Accion) {
  const yo = await prisma.appUser.findUnique({
    where: { id: ctx.userId },
    select: { accesoTotal: true, modulos: true, active: true },
  });
  if (!yo?.active) throw new ForbiddenException('Usuario inactivo.');
  if (!yo.accesoTotal && yo.modulos.includes(accionDenegada(modulo, accion))) {
    throw new ForbiddenException({
      statusCode: 403,
      message: `No tienes permiso para ${VERBO[accion]} en este módulo. Solicita que te activen el permiso en Configuración → Permisos.`,
      permiso: { modulo, accion },
    });
  }
}

const ACCION_KEY = 'permiso:accion';

@Injectable()
export class AccionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const permiso = this.reflector.get<{ modulo: string; accion: Accion }>(ACCION_KEY, context.getHandler());
    if (!permiso) return true;
    const req = context.switchToHttp().getRequest<Request & { authContext?: AuthContext }>();
    if (!req.authContext) throw new ForbiddenException('Sesión requerida.');
    await asegurarAccion(this.prisma, req.authContext, permiso.modulo, permiso.accion);
    return true;
  }
}

/** Exige que el usuario conserve la acción del módulo (va después del JwtAuthGuard del controlador). */
export const RequiereAccion = (modulo: string, accion: Accion) =>
  applyDecorators(SetMetadata(ACCION_KEY, { modulo, accion }), UseGuards(AccionGuard));
