import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { Rol } from '@/lib/roles';

/* Configuración → 09. Usuarios y Permisos. El login es por cédula + PIN; los módulos (operativos
 * y administrativos) y el autorizador se asignan en Permisos. */

export interface Usuario {
  id: string;
  fullName: string;
  documentId: string | null;
  role: Rol;
  active: boolean;
  accesoTotal: boolean;
  modulos: string[];
  autorizador: boolean;
  lastLogin: string | null;
  createdAt: string;
}

export function useUsuarios() {
  return useQuery({ queryKey: ['configuracion', 'usuarios'], queryFn: async () => (await api.get<Usuario[]>('/usuarios')).data, staleTime: 15_000 });
}

export interface CrearUsuarioInput {
  fullName: string;
  documentId: string;
  role: Rol;
  pin: string;
  active: boolean;
}

export interface EditarUsuarioInput {
  fullName?: string;
  documentId?: string;
  role?: Rol;
  pin?: string;
  active?: boolean;
}

export function useGuardarUsuario() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id?: string } & (CrearUsuarioInput | EditarUsuarioInput)) => {
      const { id, ...body } = input;
      return id ? (await api.patch<Usuario>(`/usuarios/${id}`, body)).data : (await api.post<Usuario>('/usuarios', body)).data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['configuracion'] });
      void qc.invalidateQueries({ queryKey: ['permisos'] });
    },
  });
}

export interface UsuarioPermisos {
  id: string;
  fullName: string;
  documentId: string | null;
  role: string;
  active: boolean;
  accesoTotal: boolean;
  modulos: string[];
  autorizador: boolean;
}

export function useUsuariosPermisos() {
  return useQuery({ queryKey: ['permisos', 'usuarios'], queryFn: async () => (await api.get<UsuarioPermisos[]>('/permisos/usuarios')).data });
}

export function useGuardarPermisos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, accesoTotal, modulos, autorizador }: { id: string; accesoTotal: boolean; modulos: string[]; autorizador: boolean }) => (await api.patch<UsuarioPermisos>(`/permisos/usuarios/${id}`, { accesoTotal, modulos, autorizador })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['permisos'] });
      void qc.invalidateQueries({ queryKey: ['configuracion'] });
    },
  });
}
