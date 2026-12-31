// A registry for trusted, bundled modules. No imports from the current project.
export function createRegistry() {
  const modules = new Map();
  let active;
  function register({id, activate}) {
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id) || typeof activate !== 'function' || modules.has(id)) {
      throw new Error('Invalid or duplicate Studio module: ' + id);
    }
    modules.set(id, activate);
  }
  function stop() {
    const current = active;
    active = undefined;
    if (current) {
      current.controller.abort();
      current.dispose?.();
    }
  }
  async function start(id) {
    if (active) throw new Error('Studio module already active');
    const activate = modules.get(id);
    if (!activate) throw new Error('Unknown Studio module: ' + id);
    const current = {controller: new AbortController()};
    active = current;
    try {
      const dispose = await activate({signal: current.controller.signal});
      if (dispose != null && typeof dispose !== 'function') throw new TypeError('Invalid module cleanup');
      if (active === current) current.dispose = dispose;
      else dispose?.();
    } catch (error) {
      if (active === current) stop();
      throw error;
    }
  }
  return {register, start, stop};
}
