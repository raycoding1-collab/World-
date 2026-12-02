// Kit: collects reusable "parts" (instanced) and unique "static" geometry,
// then emits a minimal number of draw calls: one InstancedMesh per part×material,
// one merged mesh per material for unique geometry.
// Adapted for Shared 3D Continuum: keeps all ornament on default layer 0.
import * as THREE from 'three';
import { merge } from './util.js';

export class Kit {
  constructor(materials) {
    this.mats = materials;
    this.parts = new Map();
    this.statics = new Map();
  }

  def(name, builder) {
    if (!this.parts.has(name)) {
      const raw = builder();
      const geos = {};
      for (const [k, v] of Object.entries(raw)) {
        if (!Array.isArray(v) && !(v && v.isBufferGeometry)) continue;
        const g = Array.isArray(v) ? merge(v.filter(Boolean)) : v;
        if (g) {
          g.computeBoundingBox();
          g.computeBoundingSphere();
          geos[k] = g;
        }
      }
      this.parts.set(name, { geos, list: [], extra: [] });
    }
    return name;
  }

  has(name) {
    return this.parts.has(name);
  }

  put(name, matrix, extra = 0) {
    const p = this.parts.get(name);
    if (!p) throw new Error('unknown part ' + name);
    p.list.push(matrix.clone());
    p.extra.push(extra);
  }

  add(matKey, geo, matrix) {
    if (!geo) return;
    const g = matrix ? geo.clone().applyMatrix4(matrix) : geo;
    if (!this.statics.has(matKey)) this.statics.set(matKey, []);
    this.statics.get(matKey).push(g);
  }

  addMany(obj, matrix) {
    for (const [k, v] of Object.entries(obj)) {
      for (const g of [].concat(v)) this.add(k, g, matrix);
    }
  }

  build(group = new THREE.Group()) {
    let tris = 0;
    let calls = 0;
    let inst = 0;

    for (const [name, p] of this.parts) {
      if (!p.list.length) continue;
      for (const [mk, g] of Object.entries(p.geos)) {
        const mat = this.mats[mk];
        if (!mat) throw new Error('missing material ' + mk);
        const geom = g.clone();
        const mesh = new THREE.InstancedMesh(geom, mat, p.list.length);
        p.list.forEach((m, i) => mesh.setMatrixAt(i, m));
        if (mat.userData.instanceExtra) {
          geom.setAttribute('aExtra', new THREE.InstancedBufferAttribute(new Float32Array(p.extra), 1));
        }
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingBox();
        mesh.computeBoundingSphere();
        mesh.castShadow = mat.userData.cast !== false;
        mesh.receiveShadow = true;
        mesh.name = name + ':' + mk;
        group.add(mesh);
        tris += (geom.attributes.position.count / 3) * p.list.length;
        calls++;
        inst += p.list.length;
      }
    }

    for (const [mk, list] of this.statics) {
      const g = merge(list);
      if (!g) continue;
      const mat = this.mats[mk];
      if (!mat) throw new Error('missing material ' + mk);
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = mat.userData.cast !== false;
      mesh.receiveShadow = true;
      mesh.name = 'static:' + mk;
      g.computeBoundingBox();
      g.computeBoundingSphere();
      group.add(mesh);
      tris += g.attributes.position.count / 3;
      calls++;
    }

    group.userData.stats = { tris: Math.round(tris), calls, inst };
    return group;
  }
}
