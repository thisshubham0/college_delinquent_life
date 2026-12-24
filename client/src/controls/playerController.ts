import * as THREE from 'three';
import {
  MOVEMENT_CONFIG,
  clamp,
  distance2D,
  lerpAngle,
  type InteractableDef,
  type PlayerAction,
} from '@campus-life/shared';

export interface ControllerState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  action: PlayerAction;
  cameraYaw: number;
  cameraPitch: number;
  cameraDistance: number;
  nearestInteractable: InteractableDef | null;
}

export type CollisionResolver = (
  prevX: number,
  prevZ: number,
  nextX: number,
  nextZ: number,
  radius: number
) => { x: number; z: number };

export interface ControllerCallbacks {
  onInteractInfo?: (item: InteractableDef) => void;
  onInteract?: (item: InteractableDef) => void;
  onReset?: () => void;
}

export class PlayerController {
  readonly state: ControllerState;
  private readonly keys = new Set<string>();
  private readonly canvas: HTMLCanvasElement;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly resolveCollision: CollisionResolver;
  private readonly interactables: readonly InteractableDef[];
  private readonly callbacks: ControllerCallbacks;

  private isDragging = false;
  private dragMoved = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerLocked = false;
  private seatedItem: InteractableDef | null = null;
  private spawnX = 0;
  private spawnZ = 12;
  private spawnYaw = Math.PI;
  private readonly camTarget = new THREE.Vector3();
  private readonly camDesired = new THREE.Vector3();

  constructor(
    canvas: HTMLCanvasElement,
    camera: THREE.PerspectiveCamera,
    resolveCollision: CollisionResolver,
    interactables: readonly InteractableDef[],
    callbacks: ControllerCallbacks = {}
  ) {
    this.canvas = canvas;
    this.camera = camera;
    this.resolveCollision = resolveCollision;
    this.interactables = interactables;
    this.callbacks = callbacks;

    this.state = {
      x: 0,
      y: 0,
      z: 12,
      yaw: Math.PI,
      speed: 0,
      action: 'idle',
      cameraYaw: Math.PI,
      cameraPitch: 0.4,
      cameraDistance: MOVEMENT_CONFIG.cameraDefaultDistance,
      nearestInteractable: null,
    };

    this.bindEvents();
  }

  setSpawn(x: number, z: number, yaw = Math.PI): void {
    this.spawnX = x;
    this.spawnZ = z;
    this.spawnYaw = yaw;
    this.teleport(x, z, yaw);
  }

  teleport(x: number, z: number, yaw = Math.PI): void {
    this.seatedItem = null;
    this.state.x = x;
    this.state.y = 0;
    this.state.z = z;
    this.state.yaw = yaw;
    this.state.cameraYaw = yaw;
    this.state.speed = 0;
    this.state.action = 'idle';
    // Snap camera immediately on fast travel
    this.camTarget.set(x, MOVEMENT_CONFIG.cameraHeightOffset, z);
    const horizDist = Math.cos(this.state.cameraPitch) * this.state.cameraDistance;
    const vertDist = Math.sin(this.state.cameraPitch) * this.state.cameraDistance;
    this.camera.position.set(
      this.camTarget.x - Math.sin(this.state.cameraYaw) * horizDist,
      this.camTarget.y + vertDist,
      this.camTarget.z - Math.cos(this.state.cameraYaw) * horizDist
    );
    this.camera.lookAt(this.camTarget);
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    this.canvas.addEventListener('dblclick', this.handleDoubleClick);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    this.canvas.removeEventListener('dblclick', this.handleDoubleClick);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
  }

  reset(): void {
    this.teleport(this.spawnX, this.spawnZ, this.spawnYaw);
    this.state.cameraPitch = 0.4;
    this.state.cameraDistance = MOVEMENT_CONFIG.cameraDefaultDistance;
    this.callbacks.onReset?.();
  }

  private handleBlur = (): void => {
    this.keys.clear();
    this.isDragging = false;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }

    if (code === 'KeyE' && !e.repeat) {
      this.tryInteract();
      return;
    }

    if (code === 'KeyR' && !e.repeat) {
      this.reset();
      return;
    }

    if (code === 'Space' && !e.repeat && this.seatedItem) {
      this.standUp();
      return;
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
  };

  private handleDoubleClick = (): void => {
    if (!this.pointerLocked) {
      try {
        const res = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
        res?.catch?.(() => {});
      } catch {
        // Drag orbiting remains available
      }
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0) return;
    this.isDragging = true;
    this.dragMoved = false;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private handleMouseMove = (e: MouseEvent): void => {
    let dx = 0;
    let dy = 0;
    if (this.pointerLocked) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (this.isDragging) {
      dx = e.clientX - this.lastPointerX;
      dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 2) this.dragMoved = true;
    } else {
      return;
    }

    const sensitivity = 0.0046;
    this.state.cameraYaw -= dx * sensitivity;
    this.state.cameraPitch = clamp(
      this.state.cameraPitch + dy * sensitivity,
      MOVEMENT_CONFIG.cameraMinPitch,
      MOVEMENT_CONFIG.cameraMaxPitch
    );
  };

  private handleMouseUp = (): void => {
    this.isDragging = false;
    void this.dragMoved;
  };

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.state.cameraDistance = clamp(
      this.state.cameraDistance + e.deltaY * 0.012,
      MOVEMENT_CONFIG.cameraMinDistance,
      MOVEMENT_CONFIG.cameraMaxDistance
    );
  };

  private standUp(): void {
    if (!this.seatedItem) return;
    const yaw = this.seatedItem.seatYaw ?? 0;
    this.state.x = this.seatedItem.x + Math.sin(yaw) * 0.95;
    this.state.z = this.seatedItem.z + Math.cos(yaw) * 0.95;
    this.seatedItem = null;
    this.state.action = 'idle';
  }

  tryInteract(): void {
    if (this.seatedItem) {
      this.standUp();
      return;
    }

    const item = this.state.nearestInteractable;
    if (!item) return;

    if (item.kind === 'seat') {
      this.seatedItem = item;
      const yaw = item.seatYaw ?? 0;
      this.state.x = item.x + Math.sin(yaw) * 0.08;
      this.state.z = item.z + Math.cos(yaw) * 0.08;
      this.state.yaw = yaw;
      this.state.speed = 0;
      this.state.action = 'sit';
    } else if (item.kind === 'info') {
      this.callbacks.onInteractInfo?.(item);
    } else {
      this.callbacks.onInteract?.(item);
    }
  }

  update(dt: number): void {
    const forwardInput =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const rightInput =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const isMovingInput = forwardInput !== 0 || rightInput !== 0;

    if (this.seatedItem && isMovingInput) {
      this.standUp();
    }

    if (this.seatedItem) {
      this.state.action = 'sit';
      this.state.speed = 0;
    } else if (isMovingInput) {
      const running = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      const targetSpeed = running ? MOVEMENT_CONFIG.runSpeed : MOVEMENT_CONFIG.walkSpeed;

      const camFwdX = Math.sin(this.state.cameraYaw);
      const camFwdZ = Math.cos(this.state.cameraYaw);
      const camRightX = -camFwdZ;
      const camRightZ = camFwdX;

      let moveX = camFwdX * forwardInput + camRightX * rightInput;
      let moveZ = camFwdZ * forwardInput + camRightZ * rightInput;
      const mag = Math.hypot(moveX, moveZ);
      if (mag > 0) {
        moveX /= mag;
        moveZ /= mag;
      }

      const nextX = this.state.x + moveX * targetSpeed * dt;
      const nextZ = this.state.z + moveZ * targetSpeed * dt;
      const resolved = this.resolveCollision(
        this.state.x,
        this.state.z,
        nextX,
        nextZ,
        MOVEMENT_CONFIG.playerRadius
      );

      this.state.speed =
        Math.hypot(resolved.x - this.state.x, resolved.z - this.state.z) / Math.max(dt, 1e-4);
      this.state.x = resolved.x;
      this.state.z = resolved.z;

      const targetYaw = Math.atan2(moveX, moveZ);
      this.state.yaw = lerpAngle(this.state.yaw, targetYaw, dt * MOVEMENT_CONFIG.turnSpeed);
      this.state.action = running ? 'run' : 'walk';
    } else {
      this.state.speed = 0;
      this.state.action = 'idle';
    }

    let best: InteractableDef | null = null;
    let bestDist: number = MOVEMENT_CONFIG.interactRadius;
    for (const item of this.interactables) {
      const d = distance2D(this.state.x, this.state.z, item.x, item.z);
      if (d <= bestDist) {
        bestDist = d;
        best = item;
      }
    }
    this.state.nearestInteractable = best;

    this.camTarget.set(this.state.x, this.state.y + MOVEMENT_CONFIG.cameraHeightOffset, this.state.z);
    const horizDist = Math.cos(this.state.cameraPitch) * this.state.cameraDistance;
    const vertDist = Math.sin(this.state.cameraPitch) * this.state.cameraDistance;

    this.camDesired.set(
      this.camTarget.x - Math.sin(this.state.cameraYaw) * horizDist,
      this.camTarget.y + vertDist,
      this.camTarget.z - Math.cos(this.state.cameraYaw) * horizDist
    );

    this.camera.position.lerp(this.camDesired, clamp(dt * 10, 0, 1));
    this.camera.lookAt(this.camTarget);
  }
}
