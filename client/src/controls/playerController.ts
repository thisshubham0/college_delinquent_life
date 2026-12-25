import * as THREE from 'three';
import {
  MOVEMENT_CONFIG,
  clamp,
  computeCharacterRelativeStep,
  distance2D,
  lerpAngle,
  type InteractableDef,
  type PlayerAction,
  type SeatNode,
} from '@campus-life/shared';

export interface ControllerState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  action: PlayerAction;
  seatId: string;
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
  isSeatOccupied?: (seatId: string) => boolean;
  /**
   * Return true if the caller handles the seat request asynchronously via the server.
   * Return false (or omit) to snap to the seat immediately locally (offline/solo preview).
   */
  onRequestSit?: (item: InteractableDef) => boolean;
  onStandUp?: (seatId: string) => void;
  onWarn?: (message: string) => void;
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
  private manualOrbitCooldown = 0;
  private sitGraceTimer = 0;
  private seatedItem: InteractableDef | null = null;
  private spawnX = 0;
  private spawnZ = 12;
  private spawnYaw = Math.PI;
  private readonly camTarget = new THREE.Vector3();
  private readonly camCurrentTarget = new THREE.Vector3();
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
      seatId: '',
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
    if (this.seatedItem) {
      const prevId = this.seatedItem.id;
      this.seatedItem = null;
      this.state.seatId = '';
      this.callbacks.onStandUp?.(prevId);
    }
    this.state.x = x;
    this.state.y = 0;
    this.state.z = z;
    this.state.yaw = yaw;
    this.state.cameraYaw = yaw;
    this.state.speed = 0;
    this.state.action = 'idle';
    this.manualOrbitCooldown = 0;
    this.sitGraceTimer = 0;
    // Snap camera immediately on fast travel
    this.camTarget.set(x, MOVEMENT_CONFIG.cameraHeightOffset, z);
    this.camCurrentTarget.copy(this.camTarget);
    const horizDist = Math.cos(this.state.cameraPitch) * this.state.cameraDistance;
    const vertDist = Math.sin(this.state.cameraPitch) * this.state.cameraDistance;
    this.camera.position.set(
      this.camCurrentTarget.x - Math.sin(this.state.cameraYaw) * horizDist,
      this.camCurrentTarget.y + vertDist,
      this.camCurrentTarget.z - Math.cos(this.state.cameraYaw) * horizDist
    );
    this.camera.lookAt(this.camCurrentTarget);
  }

  /**
   * Snaps the local player cleanly to an authoritative seat node (used by server seat_assigned or solo mode).
   */
  applySeat(seat: Pick<SeatNode, 'seatId' | 'benchId' | 'benchLabel' | 'x' | 'y' | 'z' | 'seatYaw' | 'standX' | 'standZ'>): void {
    const matched = this.interactables.find((it) => it.id === seat.seatId);
    this.seatedItem = matched ?? {
      id: seat.seatId,
      benchId: seat.benchId,
      kind: 'seat',
      label: seat.benchLabel,
      prompt: `Sit on ${seat.benchLabel}`,
      x: seat.x,
      y: seat.y,
      z: seat.z,
      seatYaw: seat.seatYaw,
      standX: seat.standX,
      standZ: seat.standZ,
    };
    this.state.seatId = seat.seatId;
    this.state.x = seat.x;
    this.state.y = seat.y;
    this.state.z = seat.z;
    this.state.yaw = seat.seatYaw;
    this.state.speed = 0;
    this.state.action = 'sit';
    // Ignore stale held movement keys right after sitting so players never instantly pop back off
    this.keys.clear();
    this.sitGraceTimer = 0.35;
  }

  clearSeatIfDenied(): void {
    if (this.seatedItem) {
      this.seatedItem = null;
      this.state.seatId = '';
      this.state.y = 0;
      this.state.action = 'idle';
    }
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
    // Give the player a brief pause before the follow camera gently re-centers behind them
    this.manualOrbitCooldown = 1.4;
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
    const item = this.seatedItem;
    const yaw = item.seatYaw ?? 0;
    const nextX = item.standX ?? item.x + Math.sin(yaw) * 1.0;
    const nextZ = item.standZ ?? item.z + Math.cos(yaw) * 1.0;
    this.state.x = nextX;
    this.state.y = 0;
    this.state.z = nextZ;
    this.state.seatId = '';
    this.seatedItem = null;
    this.state.action = 'idle';
    this.callbacks.onStandUp?.(item.id);
  }

  private findFreeSeatOnSameBench(preferred: InteractableDef): InteractableDef | null {
    const occupied = this.callbacks.isSeatOccupied;
    if (!occupied?.(preferred.id)) return preferred;
    if (!preferred.benchId) return null;
    for (const item of this.interactables) {
      if (item.kind === 'seat' && item.benchId === preferred.benchId && !occupied(item.id)) {
        return item;
      }
    }
    return null;
  }

  tryInteract(): void {
    if (this.seatedItem) {
      if (this.sitGraceTimer > 0) return;
      this.standUp();
      return;
    }

    const item = this.state.nearestInteractable;
    if (!item) return;

    if (item.kind === 'seat') {
      const targetSeat = this.findFreeSeatOnSameBench(item);
      if (!targetSeat) {
        this.callbacks.onWarn?.(`All spots on ${item.label} are occupied.`);
        return;
      }
      if (this.callbacks.onRequestSit?.(targetSeat)) {
        // Server-authoritative snap will invoke applySeat()
        return;
      }
      const yaw = targetSeat.seatYaw ?? 0;
      this.applySeat({
        seatId: targetSeat.id,
        benchId: targetSeat.benchId ?? targetSeat.id,
        benchLabel: targetSeat.label,
        x: targetSeat.x,
        y: targetSeat.y,
        z: targetSeat.z,
        seatYaw: yaw,
        standX: targetSeat.standX ?? targetSeat.x + Math.sin(yaw) * 1.0,
        standZ: targetSeat.standZ ?? targetSeat.z + Math.cos(yaw) * 1.0,
      });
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
    // Right-handed Y-up: increasing yaw turns LEFT (+X when facing +Z), decreasing yaw turns RIGHT
    const turnInput =
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) -
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0);
    const isMovingInput = forwardInput !== 0;
    const isTurningInput = turnInput !== 0;

    if (this.sitGraceTimer > 0) {
      this.sitGraceTimer = Math.max(0, this.sitGraceTimer - dt);
    }

    if (this.seatedItem && this.sitGraceTimer <= 0 && (isMovingInput || isTurningInput)) {
      this.standUp();
    }

    if (this.seatedItem) {
      this.state.action = 'sit';
      this.state.speed = 0;
    } else if (isMovingInput || isTurningInput) {
      const running = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      const step = computeCharacterRelativeStep({
        x: this.state.x,
        z: this.state.z,
        yaw: this.state.yaw,
        forwardInput,
        turnInput,
        running,
        dt,
        walkSpeed: MOVEMENT_CONFIG.walkSpeed,
        runSpeed: MOVEMENT_CONFIG.runSpeed,
        backwardSpeedFactor: MOVEMENT_CONFIG.backwardSpeedFactor,
        turnSpeed: MOVEMENT_CONFIG.characterTurnSpeed,
      });

      this.state.yaw = step.nextYaw;

      if (step.moving) {
        const resolved = this.resolveCollision(
          this.state.x,
          this.state.z,
          step.nextX,
          step.nextZ,
          MOVEMENT_CONFIG.playerRadius
        );

        this.state.speed =
          Math.hypot(resolved.x - this.state.x, resolved.z - this.state.z) / Math.max(dt, 1e-4);
        this.state.x = resolved.x;
        this.state.z = resolved.z;
        this.state.y = 0;
        this.state.action = running ? 'run' : 'walk';
      } else {
        // Turning smoothly in place with A/D
        this.state.speed = 0;
        this.state.action = 'idle';
      }

      // Immediately let the camera follow when the player actively steers left/right
      if (isTurningInput && !this.isDragging) {
        this.manualOrbitCooldown = 0;
      }
    } else {
      this.state.speed = 0;
      this.state.action = 'idle';
    }

    // Find closest interactable, preferring unoccupied seat spots when standing beside a bench
    let best: InteractableDef | null = null;
    let bestDist: number = MOVEMENT_CONFIG.interactRadius;
    let bestFreeSeat: InteractableDef | null = null;
    let bestFreeSeatDist: number = MOVEMENT_CONFIG.interactRadius;
    const occupied = this.callbacks.isSeatOccupied;

    for (const item of this.interactables) {
      const d = distance2D(this.state.x, this.state.z, item.x, item.z);
      if (d > MOVEMENT_CONFIG.interactRadius) continue;

      if (item.kind === 'seat' && !occupied?.(item.id)) {
        if (d <= bestFreeSeatDist) {
          bestFreeSeatDist = d;
          bestFreeSeat = item;
        }
      }
      if (d <= bestDist) {
        bestDist = d;
        best = item;
      }
    }
    this.state.nearestInteractable =
      best?.kind === 'seat' && bestFreeSeat ? bestFreeSeat : best;

    // Smooth third-person follow camera (frame-rate-independent exponential damping)
    if (this.manualOrbitCooldown > 0 && !this.isDragging) {
      this.manualOrbitCooldown = Math.max(0, this.manualOrbitCooldown - dt);
    }

    const shouldAutoFollowYaw =
      !this.isDragging &&
      !this.pointerLocked &&
      this.manualOrbitCooldown <= 0 &&
      (isMovingInput || isTurningInput);

    if (shouldAutoFollowYaw) {
      const yawAlpha = 1 - Math.exp(-MOVEMENT_CONFIG.cameraFollowYawRate * dt);
      this.state.cameraYaw = lerpAngle(this.state.cameraYaw, this.state.yaw, yawAlpha);
    }

    this.camTarget.set(
      this.state.x,
      this.state.y + MOVEMENT_CONFIG.cameraHeightOffset,
      this.state.z
    );
    const targetAlpha = 1 - Math.exp(-MOVEMENT_CONFIG.cameraFollowTargetRate * dt);
    this.camCurrentTarget.lerp(this.camTarget, targetAlpha);

    const horizDist = Math.cos(this.state.cameraPitch) * this.state.cameraDistance;
    const vertDist = Math.sin(this.state.cameraPitch) * this.state.cameraDistance;
    this.camDesired.set(
      this.camCurrentTarget.x - Math.sin(this.state.cameraYaw) * horizDist,
      this.camCurrentTarget.y + vertDist,
      this.camCurrentTarget.z - Math.cos(this.state.cameraYaw) * horizDist
    );

    const posAlpha = 1 - Math.exp(-MOVEMENT_CONFIG.cameraFollowPosRate * dt);
    this.camera.position.lerp(this.camDesired, posAlpha);
    this.camera.lookAt(this.camCurrentTarget);
  }
}
