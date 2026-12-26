/* Piper dual: Piper's own physics, IK and limits, mounted in the shared reference UI. */
mountDualReference({
  robot: 'piper_dual',
  title: 'Piper',
  maxGrip: PiperModel.maxGap,
  jointLimits: PiperKinematics.limits.map(([lo, hi]) => [lo * 180 / Math.PI, hi * 180 / Math.PI]),
  setJoints: (sim, side, degrees) => sim.setJoints(side, degrees),
  hideShuffle: true,
  scenes: [{ id: 'fruit_dual', title: '双臂水果入盒' }, ...TaskKit.available('piper_dual')],
  async create(render) {
    await PiperGeometryReady;
    return createPiperSimulation(await loadPhysicsEngine(), true, render);
  },
  expose(sim) {
    let side = 'left';
    window.piper = Object.freeze({
      getState: () => sim.getState(), setJoints: (q) => sim.setJoints(side, q),
      moveEE: (d, f) => sim.moveEE(side, d, f), moveTo: (p) => sim.moveTo(side, p),
      setGripper: (g) => sim.setGripper(side, g), reset: () => sim.reset(),
      selectArm: (s) => { side = s; return sim.selectArm(s); }, captureDepth: sim.captureDepth, physics: sim.physics, view: sim.view,
    });
  },
  getState: (sim) => sim.getState(),
  // Validate every requested arm before driving either one, like the reference step().
  step(sim, commands) {
    const plans = Object.entries(commands).map(([side, c]) => {
      const gap = c.gripper ? sim.getState()[side].gripperMm + c.gripper : undefined;
      if (gap !== undefined && (gap < -1e-6 || gap > PiperModel.maxGap+1e-6)) throw new RangeError('Piper 夹爪开度为 0 至 100 mm');
      return { side, ee: c.ee && c.ee.some(Boolean) ? c.ee : null, frame: c.frame, gap };
    });
    for (const p of plans) if (p.ee) sim.checkEE(p.side, p.ee, p.frame);
    for (const p of plans) {
      if (p.ee) sim.moveEE(p.side, p.ee, p.frame);
      if (p.gap !== undefined) sim.setGripper(p.side, Math.min(PiperModel.maxGap, Math.max(0, p.gap)));
    }
  },
  selectScene: (sim,id) => TaskKit.switchTo(id),
  resetView: (sim) => sim.view.resetView(),
  reset: (sim) => sim.reset(),
  randomize: (sim) => sim.reset(),
});
