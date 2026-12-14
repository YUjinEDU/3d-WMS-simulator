// Serialize into Chrome through CDP. Compare the same seeded scene with and
// without LOD and batching. The latter is a control, not an archived old build.
module.exports = function benchmark() {
  const w = window.__wms, renderer = w.renderer;
  const gl = renderer.getContext(), pixel = new Uint8Array(4);
  const Mesh = w.boxGroup.children[0].constructor;
  const extra = [];
  const batches = w.building.group.children.filter(m => m.name === "static-prop-batch");
  renderer.setSize(700, 450, false);
  function draw() {
    renderer.render(w.scene, w.camera);
    gl.readPixels(350, 225, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  }
  function measure() {
    draw();
    const start = performance.now();
    for (let i = 0; i < 5; i++) draw();
    const { calls, triangles } = renderer.info.render;
    return { calls, triangles, fps: +(5000 / (performance.now() - start)).toFixed(2) };
  }
  const optimized = measure();
  for (const row of w.stock.rows) {
    row.far.visible = false;
    row.near.visible = true;
  }
  for (const batch of batches) {
    batch.visible = false;
    const mat = batch.material.clone();
    for (let i = 0; i < batch.count; i++) {
      const mesh = new Mesh(batch.geometry, mat);
      batch.getMatrixAt(i, mesh.matrix);
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = batch.receiveShadow;
      w.scene.add(mesh);
      extra.push(mesh);
    }
  }
  const control = measure();
  for (const m of extra) w.scene.remove(m);
  for (const b of batches) b.visible = true;
  w.stock.cull(w.camera);
  renderer.setSize(w.container.clientWidth, w.container.clientHeight);
  w.hoverDirty = true;
  return { optimized, control };
};
