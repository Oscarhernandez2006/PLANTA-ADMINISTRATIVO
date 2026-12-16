import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';

const mayus = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toUpperCase() : value);
const limpio = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);
const vacioANull = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? null : value);

/* 10. Proveedores / Clientes: datos del cliente como en FrigoAPP (NIT/CC, razón social, dirección,
 * teléfono, ciudad, contacto, correo, celular, estado). El código es el consecutivo interno. */

export class BodegaPredeterminadaDto {
  @IsBoolean()
  predeterminada!: boolean;
}

class ClienteContactoDto {
  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @IsString()
  @Matches(/^[\d.-]{5,20}$/, { message: 'El NIT/CC debe ser numérico (puede llevar el dígito de verificación, ej. 900123456-7).' })
  nit?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(mayus)
  @IsString()
  @MaxLength(200)
  direccion?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @IsString()
  @MaxLength(40)
  telefono?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(mayus)
  @IsString()
  @MaxLength(100)
  ciudad?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(mayus)
  @IsString()
  @MaxLength(120)
  contacto?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(limpio)
  @IsEmail({}, { message: 'El correo no es válido.' })
  @MaxLength(120)
  correo?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @IsString()
  @MaxLength(40)
  celular?: string | null;
}

export class CrearClienteDto extends ClienteContactoDto {
  @Transform(mayus)
  @IsString()
  @MinLength(3, { message: 'Escribe la razón social o el nombre del cliente.' })
  @MaxLength(160)
  concepto!: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class EditarClienteDto extends ClienteContactoDto {
  @IsOptional()
  @Transform(mayus)
  @IsString()
  @MinLength(3, { message: 'Escribe la razón social o el nombre del cliente.' })
  @MaxLength(160)
  concepto?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/* 15. Tiendas: puntos de entrega del cliente; el código completo es NIT-código. */

export class CrearTiendaDto {
  @IsUUID('4', { message: 'Selecciona el cliente.' })
  clienteId!: string;

  @Transform(limpio)
  @IsString()
  @Matches(/^[A-Za-z0-9-]{1,20}$/, { message: 'El código de la tienda: letras, números o guion (hasta 20).' })
  codigo!: string;

  @Transform(mayus)
  @IsString()
  @MinLength(2, { message: 'Escribe el nombre de la tienda.' })
  @MaxLength(120)
  nombre!: string;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(mayus)
  @IsString()
  @MaxLength(200)
  direccion?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(mayus)
  @IsString()
  @MaxLength(100)
  ciudad?: string | null;
}

export class EditarTiendaDto {
  @IsOptional()
  @Transform(limpio)
  @IsString()
  @Matches(/^[A-Za-z0-9-]{1,20}$/, { message: 'El código de la tienda: letras, números o guion (hasta 20).' })
  codigo?: string;

  @IsOptional()
  @Transform(mayus)
  @IsString()
  @MinLength(2, { message: 'Escribe el nombre de la tienda.' })
  @MaxLength(120)
  nombre?: string;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(mayus)
  @IsString()
  @MaxLength(200)
  direccion?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(mayus)
  @IsString()
  @MaxLength(100)
  ciudad?: string | null;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/* Puntos de envío (las "sedes" de FrigoAPP): clientes de mi cliente a donde se despacha; la guía
 * de transporte sale con sus datos. */

class PuntoEnvioDatosDto {
  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @IsString()
  @Matches(/^[\d.-]{5,20}$/, { message: 'El NIT debe ser numérico (ej. 900123456-7).' })
  nit?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @IsString()
  @MaxLength(40)
  telefono?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(mayus)
  @IsString()
  @MaxLength(200)
  direccion?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(mayus)
  @IsString()
  @MaxLength(100)
  municipio?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @ValidateIf((_, v) => v != null)
  @Transform(mayus)
  @IsString()
  @MaxLength(100)
  departamento?: string | null;
}

export class CrearPuntoEnvioDto extends PuntoEnvioDatosDto {
  @IsUUID('4', { message: 'Selecciona el cliente.' })
  clienteId!: string;

  @Transform(mayus)
  @IsString()
  @MinLength(3, { message: 'Escribe la razón social del punto de envío.' })
  @MaxLength(160)
  razonSocial!: string;
}

export class EditarPuntoEnvioDto extends PuntoEnvioDatosDto {
  @IsOptional()
  @Transform(mayus)
  @IsString()
  @MinLength(3, { message: 'Escribe la razón social del punto de envío.' })
  @MaxLength(160)
  razonSocial?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
