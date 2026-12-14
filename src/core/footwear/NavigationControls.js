// Keyboard + mouse navigation with two modes.
//  Orbit (default): mouse drag rotates, right-drag pans, wheel zooms (OrbitControls);
//                   WASD / arrows move camera and target together, Q/E down/up, Shift faster.
//  Walk (F):        first-person at eye height. Mouse looks around (pointer lock, or drag when
//                   pointer lock is unavailable), WASD walks, Shift runs, Q/E lowers/raises the eye
//                   (e.g. to inspect levels 3-4), collisions with racks, walls and props.
import { Euler, Vector3 } from "three";
import { OrbitControls } from "../../lib/OrbitControls.js";

const EYE = 1.65;
const RADIUS = 0.3;

export default class NavigationControls {
  constructor(camera, dom, { colliders = [], bounds, onModeChange = () => {} } = {}) {
    this.camera = camera;
    this.dom = dom;
    this.colliders = colliders;
    this.bounds = bounds;
    this.onModeChange = onModeChange;
    this.mode = "orbit";
    this.keys = new Set();
    this.velocity = new Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.eye = EYE;

    this.orbit = new OrbitControls(camera, dom);
    this.orbit.enableKeys = false; // keys are handled here
    this.orbit.maxPolarAngle = Math.PI / 2 - 0.02; // never below the floor
    this.orbit.minDistance = 1.5;
    this.orbit.maxDistance = 260;
    this.orbit.screenSpacePanning = false;

    this.onKeyDown = (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const k = e.code;
      if (k === "KeyF") { this.setMode(this.mode === "walk" ? "orbit" : "walk"); e.preventDefault(); return; }
      if (/^(Key[WASDQE]|Arrow(Up|Down|Left|Right)|Shift(Left|Right))$/.test(k)) {
        this.keys.add(k);
        if (k.startsWith("Arrow")) e.preventDefault();
      }
    };
    this.onKeyUp = (e) => this.keys.delete(e.code);
    this.onBlur = () => this.keys.clear();
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);

    // walk-mode look: pointer lock, with click-drag fallback
    this.dragging = false;
    this.onMouseDown = (e) => {
      if (this.mode !== "walk") return;
      if (!this.isLocked()) this.requestLock();
      this.dragging = true;
    };
    this.onMouseUp = () => { this.dragging = false; };
    this.onMouseMove = (e) => {
      if (this.mode !== "walk" || !(this.isLocked() || this.dragging)) return;
      this.yaw -= e.movementX * 0.0025;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - e.movementY * 0.0025));
    };
    this.onLockChange = () => this.onModeChange(this.mode, this.isLocked());
    dom.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("mousemove", this.onMouseMove);
    document.addEventListener("pointerlockchange", this.onLockChange);
  }

  // Pointer lock can be refused (headless browsers, iframes, no user gesture). Newer browsers return a
  // promise, so the rejection must be caught there; dragging the mouse still turns the view.
  requestLock() {
    if (!this.dom.requestPointerLock) return;
    try {
      const p = this.dom.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch (err) { /* drag fallback */ }
  }

  isLocked() {
    return document.pointerLockElement === this.dom;
  }

  get target() {
    return this.orbit.target;
  }

  setMode(mode) {
    if (mode === this.mode) return;
    if (mode === "walk") {
      // start on the floor below the current orbit target, looking the same way as the camera
      const dir = new Vector3().subVectors(this.orbit.target, this.camera.position);
      this.yaw = Math.atan2(-dir.x, -dir.z);
      this.pitch = 0;
      this.eye = EYE;
      const start = this.freeSpot(this.orbit.target.x, this.orbit.target.z);
      this.camera.position.set(start.x, this.eye, start.z);
      this.orbit.enabled = false;
      this.mode = "walk";
      this.requestLock();
    } else {
      if (this.isLocked()) document.exitPointerLock();
      const fwd = this.forward();
      this.orbit.target.set(this.camera.position.x + fwd.x * 6, Math.max(0, this.camera.position.y - 1.2), this.camera.position.z + fwd.z * 6);
      this.orbit.enabled = true;
      this.mode = "orbit";
      this.orbit.update();
    }
    this.velocity.set(0, 0, 0);
    this.keys.clear();
    this.onModeChange(this.mode, this.isLocked());
  }

  // place the camera at an explicit view (always in orbit mode)
  goTo(position, target) {
    if (this.mode === "walk") this.setMode("orbit");
    this.camera.position.copy(position);
    this.orbit.target.copy(target);
    this.orbit.update();
  }

  forward() {
    return new Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  collides(x, z) {
    const b = this.bounds;
    if (b && (x < b.west || x > b.east || z < b.north || z > b.south)) return true;
    return this.colliders.some((c) => x > c.minX - RADIUS && x < c.maxX + RADIUS && z > c.minZ - RADIUS && z < c.maxZ + RADIUS);
  }

  freeSpot(x, z) {
    if (!this.collides(x, z)) return { x, z };
    for (let r = 0.5; r < 15; r += 0.5) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (!this.collides(px, pz)) return { x: px, z: pz };
      }
    }
    return { x, z };
  }

  axis() {
    const k = this.keys;
    const f = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
    const r = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
    const u = (k.has("KeyE") ? 1 : 0) - (k.has("KeyQ") ? 1 : 0);
    const fast = k.has("ShiftLeft") || k.has("ShiftRight");
    return { f, r, u, fast };
  }

  update(dt) {
    const { f, r, u, fast } = this.axis();
    if (this.mode === "orbit") {
      if (f || r || u) {
        // speed scales with distance so it feels the same zoomed in or out
        const dist = this.camera.position.distanceTo(this.orbit.target);
        const speed = Math.max(4, dist * 0.6) * (fast ? 3 : 1) * dt;
        const fwd = new Vector3().subVectors(this.orbit.target, this.camera.position).setY(0).normalize();
        const right = new Vector3(-fwd.z, 0, fwd.x);
        const move = fwd.multiplyScalar(f * speed).add(right.multiplyScalar(r * speed));
        move.y = u * speed * 0.6;
        if (this.orbit.target.y + move.y < 0) move.y = -this.orbit.target.y;
        this.camera.position.add(move);
        this.orbit.target.add(move);
      }
      // Constrain the pivot and translate the camera by the same correction.
      // Elevated views can still frame the building from outside its walls.
      if (this.bounds) {
        const b = this.bounds, t = this.orbit.target, p = this.camera.position;
        const before = t.clone();
        t.x = Math.max(b.west + 1, Math.min(b.east - 1, t.x));
        t.z = Math.max(b.north + 1, Math.min(b.south - 1, t.z));
        t.y = Math.max(0, Math.min(8, t.y));
        p.add(t.clone().sub(before));
        if (p.y < 10) {
          p.x = Math.max(b.west + 0.5, Math.min(b.east - 0.5, p.x));
          p.z = Math.max(b.north + 0.5, Math.min(b.south - 0.5, p.z));
        }
      }
      this.orbit.update();
      return;
    }

    // walk
    // Integrate exponential acceleration exactly, then subdivide collision checks.
    const speed = fast ? 4.5 : 1.8;
    const fwd = this.forward();
    const right = new Vector3(-fwd.z, 0, fwd.x);
    const wanted = fwd.multiplyScalar(f).addScaledVector(right, r).normalize().multiplyScalar(speed);
    const blend = 1 - Math.exp(-12 * dt);
    const move = this.velocity.clone().sub(wanted).multiplyScalar(blend / 12).addScaledVector(wanted, dt);
    this.velocity.lerp(wanted, blend);
    const p = this.camera.position;
    const steps = Math.max(1, Math.ceil(move.length() / RADIUS));
    const dx = move.x / steps, dz = move.z / steps;
    for (let i = 0; i < steps; i++) {
      if (dx && !this.collides(p.x + dx, p.z)) p.x += dx;
      if (dz && !this.collides(p.x, p.z + dz)) p.z += dz;
    }
    this.eye = Math.max(0.6, Math.min(7.5, this.eye + u * 1.5 * dt));
    p.y = this.eye;
    this.camera.quaternion.setFromEuler(new Euler(this.pitch, this.yaw, 0, "YXZ"));
  }

  dispose() {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    this.dom.removeEventListener("mousedown", this.onMouseDown);
    document.removeEventListener("pointerlockchange", this.onLockChange);
    this.orbit.dispose();
  }
}
