import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { SIN_MODULOS_ADMINISTRATIVOS, tieneAlgunModuloAdministrativo } from '../../common/auth/modulos-administrativos';
import { CheckCedulaDto } from './dto/check-cedula.dto';
import { LoginDto } from './dto/login.dto';
import { VerifyModuloDto } from './dto/verify-modulo.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async checkCedula(dto: CheckCedulaDto) {
    const user = await this.prisma.appUser.findUnique({
      where: { documentId: dto.documentId },
      select: { fullName: true, active: true, pinHash: true },
    });
    const exists = !!user && user.active && !!user.pinHash;
    return { exists, fullName: exists ? user!.fullName : null };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.appUser.findUnique({
      where: { documentId: dto.documentId },
      include: {
        plant: { select: { id: true, code: true, legalName: true } },
      },
    });

    // Mensaje genérico para no revelar si la cédula existe.
    if (!user || !user.active || !user.pinHash) {
      throw new UnauthorizedException('Cédula o PIN incorrectos.');
    }

    const ok = await bcrypt.compare(dto.pin, user.pinHash);
    if (!ok) {
      throw new UnauthorizedException('Cédula o PIN incorrectos.');
    }
    // Este API es del administrativo: sin módulos administrativos no hay nada que usar.
    if (!tieneAlgunModuloAdministrativo(user)) {
      throw new UnauthorizedException(SIN_MODULOS_ADMINISTRATIVOS);
    }
    await this.prisma.appUser.update({
      where: { id: user.id },
      data: { lastLogin: new Date() },
    });

    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      plantId: user.plantId,
      role: user.role,
    });

    return {
      accessToken,
      user: {
        id: user.id,
        fullName: user.fullName,
        documentId: user.documentId,
        role: user.role,
        accesoTotal: user.accesoTotal,
        modulos: user.modulos,
        plant: user.plant,
      },
    };
  }

  async me(ctx: AuthContext) {
    const user = await this.prisma.appUser.findUnique({
      where: { id: ctx.userId },
      select: {
        id: true,
        fullName: true,
        documentId: true,
        role: true,
        accesoTotal: true,
        modulos: true,
        plant: { select: { id: true, code: true, legalName: true } },
      },
    });
    if (!user) {
      throw new UnauthorizedException('Sesión inválida.');
    }
    return user;
  }

  /** Verifica credenciales de un administrador (para autorizar acciones sensibles). */
  async verifyAdmin(dto: LoginDto) {
    const user = await this.prisma.appUser.findUnique({
      where: { documentId: dto.documentId },
      select: { active: true, pinHash: true, autorizador: true, fullName: true },
    });

    // Solo usuarios marcados como "Autorizador de operaciones" (Configuración → Permisos),
    // sin importar su rol.
    const puedeAutorizar = !!user && user.active && !!user.pinHash && user.autorizador;

    if (!puedeAutorizar || !(await bcrypt.compare(dto.pin, user!.pinHash!))) {
      throw new UnauthorizedException('Código de autorización inválido: la cédula no es de un autorizador o el PIN no coincide.');
    }

    return { ok: true, fullName: user!.fullName };
  }

  /**
   * Verifica cédula + PIN de cualquier usuario activo con acceso a un módulo (para autorizar
   * pantallas que se abren sin sesión, como Parámetros estación desde el ingreso).
   */
  async verifyModulo(dto: VerifyModuloDto) {
    const user = await this.prisma.appUser.findUnique({
      where: { documentId: dto.documentId },
      select: { active: true, pinHash: true, fullName: true, documentId: true, accesoTotal: true, modulos: true },
    });
    if (!user || !user.active || !user.pinHash || !(await bcrypt.compare(dto.pin, user.pinHash))) {
      throw new UnauthorizedException('Cédula o PIN incorrectos.');
    }
    if (!user.accesoTotal && !user.modulos.includes(dto.modulo)) {
      throw new UnauthorizedException(`${user.fullName} no tiene permiso para ${dto.modulo}.`);
    }
    // Token corto limitado al módulo autorizado, para pantallas que se abren sin sesión completa.
    const token = await this.jwt.signAsync(
      { tipo: 'supervision', modulo: dto.modulo, nombre: user.fullName, documentId: user.documentId },
      { expiresIn: '4h' },
    );
    return { ok: true, fullName: user.fullName, documentId: user.documentId, token };
  }
}
