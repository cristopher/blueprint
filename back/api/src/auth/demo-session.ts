import { demoEnabled } from '@destraba/database';

export { demoEnabled };

// Demo users use the regular password, token rotation, and project guards.
export function sessionAllowed(user: { isDemo: boolean }): boolean {
  return !user.isDemo || demoEnabled();
}
