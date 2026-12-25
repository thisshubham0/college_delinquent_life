import * as THREE from 'three';
import {
  clamp,
  lerp,
  lerpAngle,
  type AvatarConfig,
  type PlayerAction,
  type RemotePlayerSnapshot,
} from '@campus-life/shared';
import { createPlayerRig, type PlayerRig } from './playerModel.js';

interface RemoteAvatar {
  sessionId: string;
  displayName: string;
  shirtColor: number;
  rig: PlayerRig;
  labelSprite: THREE.Sprite;
  labelTexture: THREE.CanvasTexture;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  action: PlayerAction;
  connected: boolean;
}

function makeNameplate(name: string, accentHex: number): { sprite: THREE.Sprite; texture: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = 'rgba(250, 245, 236, 0.92)';
    const padX = 18;
    const w = 256 - padX * 2;
    ctx.beginPath();
    ctx.roundRect(padX, 10, w, 44, 22);
    ctx.fill();

    ctx.strokeStyle = `#${accentHex.toString(16).padStart(6, '0')}`;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = '#241b14';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.slice(0, 14), 128, 33);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(2.1, 0.52, 1);
  sprite.position.set(0, 2.28, 0);
  sprite.renderOrder = 2;
  return { sprite, texture };
}

export class RemotePlayersManager {
  readonly group = new THREE.Group();
  private readonly avatars = new Map<string, RemoteAvatar>();

  syncSnapshot(players: RemotePlayerSnapshot[], selfSessionId: string): void {
    const alive = new Set<string>();

    for (const p of players) {
      if (p.sessionId === selfSessionId) continue;
      alive.add(p.sessionId);

      const existing = this.avatars.get(p.sessionId);
      if (existing) {
        if (existing.displayName !== p.displayName) {
          existing.rig.root.remove(existing.labelSprite);
          existing.labelTexture.dispose();
          existing.labelSprite.material.dispose();
          const { sprite, texture } = makeNameplate(p.displayName, p.shirtColor);
          existing.rig.root.add(sprite);
          existing.labelSprite = sprite;
          existing.labelTexture = texture;
          existing.displayName = p.displayName;
        }
        existing.targetX = p.x;
        existing.targetY = p.y;
        existing.targetZ = p.z;
        existing.targetYaw = p.yaw;
        existing.action = p.action;
        existing.connected = p.connected;
        existing.rig.root.visible = true;
        existing.labelSprite.material.opacity = p.connected ? 1 : 0.45;
      } else {
        const rig = createPlayerRig({ shirtColor: p.shirtColor });
        rig.root.position.set(p.x, p.y, p.z);
        rig.root.rotation.y = p.yaw;
        const { sprite, texture } = makeNameplate(p.displayName, p.shirtColor);
        rig.root.add(sprite);
        this.group.add(rig.root);

        this.avatars.set(p.sessionId, {
          sessionId: p.sessionId,
          displayName: p.displayName,
          shirtColor: p.shirtColor,
          rig,
          labelSprite: sprite,
          labelTexture: texture,
          targetX: p.x,
          targetY: p.y,
          targetZ: p.z,
          targetYaw: p.yaw,
          action: p.action,
          connected: p.connected,
        });
      }
    }

    for (const [id, av] of this.avatars) {
      if (!alive.has(id)) {
        this.group.remove(av.rig.root);
        av.labelTexture.dispose();
        av.labelSprite.material.dispose();
        this.avatars.delete(id);
      }
    }
  }

  update(dt: number): void {
    const alpha = clamp(dt * 12, 0, 1);
    for (const av of this.avatars.values()) {
      const pos = av.rig.root.position;
      const dist = Math.hypot(av.targetX - pos.x, av.targetZ - pos.z);
      if (dist > 30) {
        // Snap cleanly on fast-travel teleports
        pos.set(av.targetX, av.targetY, av.targetZ);
      } else {
        pos.x = lerp(pos.x, av.targetX, alpha);
        pos.y = lerp(pos.y, av.targetY, alpha);
        pos.z = lerp(pos.z, av.targetZ, alpha);
      }
      av.rig.root.rotation.y = lerpAngle(av.rig.root.rotation.y, av.targetYaw, alpha);
      av.rig.updateAnimation(av.action, dt);
    }
  }

  applyAvatar(sessionId: string, config: AvatarConfig): void {
    const av = this.avatars.get(sessionId);
    if (!av) return;
    av.rig.applyAppearance(config, config.signedFaceUrl ?? null);
  }

  clear(): void {
    for (const av of this.avatars.values()) {
      this.group.remove(av.rig.root);
      av.labelTexture.dispose();
      av.labelSprite.material.dispose();
    }
    this.avatars.clear();
  }
}
