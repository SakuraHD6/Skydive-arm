/* Panda dual: reference simulation and view, mounted in the shared reference UI. */
mountDualReference({
  robot: 'panda_dual',
  title: 'Franka Panda',
  maxGrip: 80,
  jointLimits: PandaKinematics.limits.map(([lo, hi]) => [lo * 180 / Math.PI, hi * 180 / Math.PI]),
  setJoints: (api, side, degrees) => {
    const current = api.getState()[side].jointsDeg;
    return api.step({ [side]: { joints: degrees.map((v, i) => v - current[i]) } });
  },
  scenes: [
    { id: 'lift_pot', title: '双臂抬锅' },
    { id: 'stack_blocks_two', title: '积木堆叠' },
  ],
  async create(render, fatal) {
    return createDualSimulation(await loadPhysicsEngine(), render, fatal);
  },
  expose(api) { window.skydive = api; },
  getState: (api) => api.getState(),
  step: (api, commands) => api.step(commands),
  selectScene: (api, id) => api.selectScene(id),
  resetView: (api) => api.resetView(),
  reset: (api) => api.reset(),
  randomize: (api) => api.randomize(),
  setDepth: (api, side, enabled) => api.setDepth(side, enabled),
});
