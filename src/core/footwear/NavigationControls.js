// Keyboard + mouse navigation with three modes + agent Follow tracking:
//  Orbit (default): mouse drag rotates, right-drag pans, wheel zooms (OrbitControls);
//                   WASD / arrows move camera and target together, Q/E down/up, Shift faster.
//  Walk (F):        first-person at eye height with rack/wall/prop collisions.
//  Top (T):         orthographic top-down view looking straight down (north up);
//                   mouse drag pans, wheel zooms, WASD/arrows pan, Q/E zoom.
//  Follow (V / click): smoothly tracks a picker/forklift/packer in shoulder, behind, or top-follow
//                      style; mouse orbits/zooms freely around the agent; Esc or WASD exits follow.
import { Euler, OrthographicCamera, Vector3 } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildClearance } from "./followClearance";

const EYE = 1.65;
const RADIUS = 0.3;

export default class NavigationControls {
  constructor(camera, dom, { colliders = [], racks = [], bounds, reach = bounds, onModeChange = () => {}, onFollowChange = () => {} } = {}) {
    this.camera = camera; // perspective camera (orbit / walk / shoulder / behind)
    this.dom = dom;
    this.colliders = colliders;
    this.bounds = bounds; // the hall: walk and plan view stay in it
    this.reach = reach; // what the orbit view may look at: the hall and the ground round it
    this.indoors = false; // camera and target were both in the hall at the last orbit update
    this.onModeChange = onModeChange;
    this.onFollowChange = onFollowChange;
    this.mode = "orbit";
    this.keys = new Set();
    this.velocity = new Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.eye = EYE;

    // Orthographic camera for Top-View & Top-Follow
    const aspect = (dom.clientWidth || 1400) / Math.max(1, dom.clientHeight || 900);
    const spanZ = bounds ? (bounds.south - bounds.north) : 70;
    const spanX = bounds ? (bounds.east - bounds.west) : 70;
    this.topCenter = new Vector3(
      bounds ? (bounds.west + bounds.east) / 2 : 0,
      0,
      bounds ? (bounds.north + bounds.south) / 2 : 0
    );
    this.topHalfH = Math.max(spanZ * 0.56, (spanX * 0.56) / Math.max(0.5, aspect));
    this.topMaxHalfH = Math.max(46, this.topHalfH * 1.25);
    this.ortho = new OrthographicCamera(-this.topHalfH * aspect, this.topHalfH * aspect, this.topHalfH, -this.topHalfH, 0.5, 220);
    this.ortho.up.set(0, 0, -1); // north (-Z) is up on screen
    this.syncOrtho();

    // Follow camera state
    this.followAgent = null;
    this.followStyle = "shoulder"; // "shoulder" | "behind" | "top"
    this.followAnchor = new Vector3();
    this.clearance = buildClearance(racks);
    this.followView = camera.clone();
    this.followUserOrbiting = false;
    this.followHasMoved = false;

    this.orbit = new OrbitControls(camera, dom);
    this.orbit.enableKeys = false;
    this.orbit.maxPolarAngle = Math.PI / 2 - 0.02;
    this.orbit.minDistance = 1.2;
    this.orbit.maxDistance = 260;
    this.orbit.screenSpacePanning = false;
    this.orbit.addEventListener("start", () => {
      if (this.followAgent) this.followUserOrbiting = true;
    });
    this.orbit.addEventListener("end", () => {
      this.followUserOrbiting = false;
    });

    this.onKeyDown = (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const k = e.code;
      if (k === "Escape" && this.followAgent) {
        this.clearFollow();
        return;
      }
      if (k === "KeyF") {
        this.clearFollow();
        this.setMode(this.mode === "walk" ? "orbit" : "walk");
        e.preventDefault();
        return;
      }
      if (k === "KeyT") {
        this.clearFollow();
        this.setMode(this.mode === "top" ? "orbit" : "top");
        e.preventDefault();
        return;
      }
      if (/^(Key[WASDQE]|Arrow(Up|Down|Left|Right)|Shift(Left|Right))$/.test(k)) {
        if (this.followAgent && /^(Key[WASD]|Arrow)/.test(k)) {
          this.clearFollow();
        }
        this.keys.add(k);
        if (k.startsWith("Arrow")) e.preventDefault();
      }
    };
    this.onKeyUp = (e) => this.keys.delete(e.code);
    this.onBlur = () => this.keys.clear();
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);

    // Mouse handlers: walk look + top-view pan/zoom
    this.dragging = false;
    this.topDragging = false;
    this.lastMouse = { x: 0, y: 0 };
    this.onMouseDown = (e) => {
      this.lastMouse = { x: e.clientX, y: e.clientY };
      if (this.mode === "walk") {
        if (!this.isLocked()) this.requestLock();
        this.dragging = true;
      } else if (this.mode === "top") {
        this.topDragging = true;
      }
    };
    this.onMouseUp = () => {
      this.dragging = false;
      this.topDragging = false;
    };
    this.onMouseMove = (e) => {
      if (this.mode === "walk" && (this.isLocked() || this.dragging)) {
        this.yaw -= e.movementX * 0.0025;
        this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - e.movementY * 0.0025));
      } else if (this.mode === "top" && this.topDragging) {
        const dx = e.clientX - this.lastMouse.x;
        const dy = e.clientY - this.lastMouse.y;
        this.lastMouse = { x: e.clientX, y: e.clientY };
        if (this.followAgent && Math.hypot(dx, dy) > 2) this.clearFollow();
        const mPerPx = (this.topHalfH * 2) / Math.max(1, this.dom.clientHeight);
        this.topCenter.x -= dx * mPerPx;
        this.topCenter.z -= dy * mPerPx;
        this.clampTop();
        this.syncOrtho();
        this.dirty = true;
      }
    };
    this.onWheel = (e) => {
      if (this.mode !== "top") return;
      e.preventDefault();
      const factor = Math.exp(e.deltaY * 0.0012);
      this.topHalfH = Math.max(6, Math.min(this.topMaxHalfH, this.topHalfH * factor));
      this.syncOrtho();
      this.dirty = true;
    };
    this.onContextMenu = (e) => {
      if (this.mode === "top") e.preventDefault();
    };
    this.onLockChange = () => this.onModeChange(this.mode, this.isLocked());
    dom.addEventListener("mousedown", this.onMouseDown);
    dom.addEventListener("wheel", this.onWheel, { passive: false });
    dom.addEventListener("contextmenu", this.onContextMenu);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("mousemove", this.onMouseMove);
    document.addEventListener("pointerlockchange", this.onLockChange);
  }

  get activeCamera() {
    if (this.mode === "top") return this.ortho;
    return this.followAgent && this.mode === "orbit" ? this.followView : this.camera;
  }

  clampTop() {
    if (!this.bounds) return;
    const b = this.bounds;
    this.topCenter.x = Math.max(b.west, Math.min(b.east, this.topCenter.x));
    this.topCenter.z = Math.max(b.north, Math.min(b.south, this.topCenter.z));
  }

  syncOrtho() {
    const aspect = (this.dom.clientWidth || 1400) / Math.max(1, this.dom.clientHeight || 900);
    const hh = this.topHalfH;
    const hw = hh * aspect;
    this.ortho.left = -hw;
    this.ortho.right = hw;
    this.ortho.top = hh;
    this.ortho.bottom = -hh;
    this.ortho.position.set(this.topCenter.x, 90, this.topCenter.z);
    this.ortho.lookAt(this.topCenter.x, 0, this.topCenter.z);
    this.ortho.updateProjectionMatrix();
    this.ortho.updateMatrixWorld();
  }

  resize(w, h) {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.syncOrtho();
  }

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
    if (this.mode === "walk" && this.isLocked()) document.exitPointerLock();

    if (mode === "walk") {
      const dir = new Vector3().subVectors(this.orbit.target, this.camera.position);
      this.yaw = Math.atan2(-dir.x, -dir.z);
      this.pitch = 0;
      this.eye = EYE;
      const start = this.freeSpot(this.orbit.target.x, this.orbit.target.z);
      this.camera.position.set(start.x, this.eye, start.z);
      this.orbit.enabled = false;
      this.mode = "walk";
      this.requestLock();
    } else if (mode === "top") {
      this.orbit.enabled = false;
      if (this.bounds && !this.followAgent) {
        const aspect = (this.dom.clientWidth || 1400) / Math.max(1, this.dom.clientHeight || 900);
        // Frame the hall squarely in the open viewport (slight +X center shift offsets the right-hand HUD panel)
        const spanZ = this.bounds.south - this.bounds.north;
        const spanX = this.bounds.east - this.bounds.west;
        this.topCenter.set((this.bounds.west + this.bounds.east) / 2 + 2.5, 0, (this.bounds.north + this.bounds.south) / 2);
        this.topHalfH = Math.max(spanZ * 0.52, (spanX * 0.52) / Math.max(0.5, aspect));
      }
      this.mode = "top";
      this.syncOrtho();
    } else {
      if (this.mode === "walk") {
        const fwd = this.forward();
        this.orbit.target.set(this.camera.position.x + fwd.x * 6, Math.max(0, this.camera.position.y - 1.2), this.camera.position.z + fwd.z * 6);
      } else if (this.mode === "top") {
        this.orbit.target.set(this.topCenter.x, 0, this.topCenter.z);
        this.camera.position.set(this.topCenter.x + 12, Math.max(22, this.topHalfH * 1.4), this.topCenter.z + Math.max(16, this.topHalfH * 0.9));
      }
      this.orbit.enabled = true;
      this.mode = "orbit";
      this.orbit.update();
    }
    this.velocity.set(0, 0, 0);
    this.keys.clear();
    this.dirty = true;
    this.onModeChange(this.mode, this.isLocked());
  }

  // Enter or switch Follow mode on an agent (picker, forklift, packer, or dispatch shuttle).
  setFollow(agent, style = this.followStyle) {
    if (!agent) { this.clearFollow(); return; }
    this.followAgent = agent;
    this.followStyle = style;
    this.followAnchor.set(agent.pos.x, 1.25, agent.pos.z);
    this.followUserOrbiting = false;
    this.followHasMoved = false;

    if (style === "top") {
      this.topCenter.set(agent.pos.x, 0, agent.pos.z);
      this.topHalfH = 14;
      this.setMode("top");
      this.syncOrtho();
    } else {
      this.setMode("orbit");
      const h = agent.heading || 0;
      const fx = Math.cos(h), fz = -Math.sin(h);
      const rx = -fz, rz = fx;
      const dist = style === "behind" ? 2.2 : 3.4;
      const height = style === "behind" ? 1.95 : 2.25;
      const sideOff = style === "behind" ? 0.0 : 0.72;
      this.orbit.target.set(agent.pos.x + fx * 0.45, 1.25, agent.pos.z + fz * 0.45);
      this.camera.position.set(
        agent.pos.x - fx * dist + rx * sideOff,
        height,
        agent.pos.z - fz * dist + rz * sideOff
      );
      this.orbit.update();
    }
    this.dirty = true;
    if (style !== "top") this.correctFollowView();
    this.onFollowChange(this.followAgent, this.followStyle);
  }

  clearFollow() {
    if (!this.followAgent) return;
    this.followAgent = null;
    this.followUserOrbiting = false;
    this.dirty = true;
    this.onFollowChange(null, this.followStyle);
  }

  // place the camera at an explicit view (always in orbit mode)
  goTo(position, target) {
    this.clearFollow();
    if (this.mode !== "orbit") this.setMode("orbit");
    this.camera.position.copy(position);
    this.orbit.target.copy(target);
    this.orbit.update();
    this.dirty = true;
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

  // Preserve the user's zoom and orbit. Only the rendered camera is pulled in.
  correctFollowView() {
    const { x, z } = this.followAgent.pos;
    const view = this.followView.copy(this.camera, false);
    const dx = view.position.x - x, dz = view.position.z - z;
    const scale = this.clearance(x, z, dx, dz);
    this.followAnchor.set(x, 1.25, z);
    if (scale < 1) {
      view.position.x = x + dx * scale;
      view.position.z = z + dz * scale;
      // When shoulder view faces a shelf, look down the aisle instead.
      if (Math.hypot(dx, dz) * scale < 1.25) {
        const along = dx < 0 ? -2 : 2;
        const forward = this.clearance(x, z, along, 0);
        const back = this.clearance(x, z, -along, 0);
        view.position.x = x + along * (forward >= 0.65 || forward >= back ? forward : -back);
        view.position.z = z;
        view.position.y = 2.35;
      }
    }
    view.lookAt(this.followAnchor);
    view.updateMatrixWorld();
  }

  updateFollow(dt, freshAgent) {
    if (!this.followAgent) return;
    if (freshAgent) this.followAgent = freshAgent;
    const a = this.followAgent;
    const alpha = 1 - Math.exp(-7.5 * dt);

    if (this.followStyle === "top") {
      this.topCenter.x += (a.pos.x - this.topCenter.x) * alpha;
      this.topCenter.z += (a.pos.z - this.topCenter.z) * alpha;
      this.clampTop();
      this.syncOrtho();
      this.dirty = true;
      return;
    }

    // Smoothly track agent in 3D orbit space while allowing free mouse orbit & zoom around agent
    const h = a.heading || 0;
    const fx = Math.cos(h), fz = -Math.sin(h);
    const desiredTgtX = a.pos.x + fx * 0.35;
    const desiredTgtZ = a.pos.z + fz * 0.35;
    const dx = (desiredTgtX - this.orbit.target.x) * alpha;
    const dz = (desiredTgtZ - this.orbit.target.z) * alpha;
    this.orbit.target.x += dx;
    this.orbit.target.y += (1.25 - this.orbit.target.y) * alpha;
    this.orbit.target.z += dz;
    this.camera.position.x += dx;
    this.camera.position.z += dz;

    // In "behind" mode (when user is not dragging mouse), gently align camera behind agent's heading
    if (this.followStyle === "behind" && !this.followUserOrbiting) {
      const dist = Math.max(1.6, Math.min(6.0, this.camera.position.distanceTo(this.orbit.target)));
      const goalX = this.orbit.target.x - fx * dist;
      const goalZ = this.orbit.target.z - fz * dist;
      const rotAlpha = 1 - Math.exp(-3.5 * dt);
      this.camera.position.x += (goalX - this.camera.position.x) * rotAlpha;
      this.camera.position.z += (goalZ - this.camera.position.z) * rotAlpha;
      this.camera.position.y += (1.95 - this.camera.position.y) * rotAlpha;
    }

    this.orbit.update();
    this.correctFollowView();
    this.dirty = true;
  }

  inHall(v) {
    const b = this.bounds;
    return v.x >= b.west && v.x <= b.east && v.z >= b.north && v.z <= b.south;
  }

  update(dt) {
    const { f, r, u, fast } = this.axis();

    if (this.mode === "top") {
      if (f || r || u) {
        const panSpeed = Math.max(8, this.topHalfH * 1.1) * (fast ? 2.5 : 1) * dt;
        this.topCenter.x += r * panSpeed;
        this.topCenter.z -= f * panSpeed; // W moves north (-Z)
        if (u) {
          this.topHalfH = Math.max(6, Math.min(this.topMaxHalfH, this.topHalfH * Math.exp(u * dt * 1.1)));
        }
        this.clampTop();
        this.syncOrtho();
        this.dirty = true;
      }
      return;
    }

    if (this.mode === "orbit") {
      if (f || r || u) {
        const dist = this.camera.position.distanceTo(this.orbit.target);
        const speed = Math.max(4, dist * 0.6) * (fast ? 3 : 1) * dt;
        const fwd = new Vector3().subVectors(this.orbit.target, this.camera.position).setY(0).normalize();
        const right = new Vector3(-fwd.z, 0, fwd.x);
        const move = fwd.multiplyScalar(f * speed).add(right.multiplyScalar(r * speed));
        move.y = u * speed * 0.6;
        if (this.orbit.target.y + move.y < 0) move.y = -this.orbit.target.y;
        this.camera.position.add(move);
        this.orbit.target.add(move);
        this.dirty = true;
      }
      if (this.bounds && !this.followAgent) {
        const b = this.bounds, w = this.reach, t = this.orbit.target, p = this.camera.position;
        const before = t.clone();
        t.x = Math.max(w.west + 1, Math.min(w.east - 1, t.x));
        t.z = Math.max(w.north + 1, Math.min(w.south - 1, t.z));
        const inside = this.inHall(t);
        t.y = Math.max(inside ? 0 : -1.2, Math.min(8, t.y)); // the yard lies below the hall floor
        p.add(t.clone().sub(before));
        // A low camera looking about indoors does not leave through a wall; one outdoors is not pulled in.
        if (p.y < 10 && inside && this.indoors) {
          p.x = Math.max(b.west + 0.5, Math.min(b.east - 0.5, p.x));
          p.z = Math.max(b.north + 0.5, Math.min(b.south - 0.5, p.z));
        }
        this.indoors = inside && this.inHall(p);
      }
      this.orbit.update();
      return;
    }

    // walk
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
    this.dom.removeEventListener("wheel", this.onWheel);
    this.dom.removeEventListener("contextmenu", this.onContextMenu);
    document.removeEventListener("pointerlockchange", this.onLockChange);
    this.orbit.dispose();
  }
}
