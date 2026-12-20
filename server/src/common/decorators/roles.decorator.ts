import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';
/** 限定角色，如 @Roles('ADMIN') */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
