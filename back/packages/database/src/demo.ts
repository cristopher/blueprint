export function demoEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.AUTO_SEED_DEMO !== 'true') return false;
  if (env.NODE_ENV !== 'demo' && env.NODE_ENV !== 'test') {
    throw new Error('AUTO_SEED_DEMO requiere NODE_ENV=demo o test.');
  }
  return true;
}
