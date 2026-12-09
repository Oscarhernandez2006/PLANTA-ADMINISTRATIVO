import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class UpdatePermisosDto {
  @IsBoolean()
  accesoTotal!: boolean;

  /** Autorizador de operaciones: valida acciones sensibles con su cédula + PIN. */
  @IsOptional()
  @IsBoolean()
  autorizador?: boolean;

  // Rutas del menú a las que tiene acceso (ej. "/peso-en-pie") y acciones
  // quitadas de un módulo (ej. "-/canal-caliente:editar").
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  @Matches(/^-?\/[a-z0-9\-/]+(:[a-z]+)?$/, { each: true, message: 'Módulo inválido.' })
  modulos!: string[];
}
