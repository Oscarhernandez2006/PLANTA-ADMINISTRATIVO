import { IsNotEmpty, IsString, Matches } from 'class-validator';
import { LoginDto } from './login.dto';

export class VerifyModuloDto extends LoginDto {
  /** Ruta del módulo cuyo permiso se exige (p. ej. /configuracion/parametros-estacion). */
  @IsString()
  @IsNotEmpty()
  @Matches(/^\/[a-z0-9/-]+$/i, { message: 'Módulo no válido.' })
  modulo!: string;
}
