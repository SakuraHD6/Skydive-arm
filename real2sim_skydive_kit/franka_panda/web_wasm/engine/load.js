/* Shared load entry for the locally packaged MuJoCo Wasm runtime. */
async function loadPiperPhysics() {
  return await mujoco();
}
