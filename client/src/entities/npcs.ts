import * as THREE from 'three';
import npcsJson from '@campus-life/shared/data/npcs.json';
import type { FastTravelPoint, InteractableDef, NpcDef } from '@campus-life/shared';
import { createPlayerRig, type PlayerRig } from './playerModel.js';

export const NPC_DEFS = npcsJson as unknown as NpcDef[];

function makeNpcLabel(name: string, role: string, accentHex: number): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 84;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 320, 84);
    ctx.fillStyle = 'rgba(252, 247, 238, 0.94)';
    ctx.beginPath();
    ctx.roundRect(14, 10, 292, 64, 18);
    ctx.fill();
    ctx.strokeStyle = `#${accentHex.toString(16).padStart(6, '0')}`;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#231a13';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(name.slice(0, 20), 160, 38);

    ctx.fillStyle = '#625243';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(role.slice(0, 26), 160, 60);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.45, 0.65, 1);
  sprite.position.set(0, 2.38, 0);
  sprite.renderOrder = 2;
  return sprite;
}

export interface NpcWorldInstance {
  def: NpcDef;
  rig: PlayerRig;
  x: number;
  z: number;
}

export interface NpcsBuildResult {
  group: THREE.Group;
  instances: NpcWorldInstance[];
  interactables: InteractableDef[];
}

/**
 * Spawns all data-driven NPCs from shared/data/npcs.json using generic stylized avatars
 * (zero photo likeness for real faculty).
 */
export function buildNpcs(fastTravel: readonly FastTravelPoint[]): NpcsBuildResult {
  const group = new THREE.Group();
  const instances: NpcWorldInstance[] = [];
  const interactables: InteractableDef[] = [];

  for (const def of NPC_DEFS) {
    const anchor = fastTravel.find((f) => f.id === def.locationId);
    if (!anchor) continue;

    const wx = anchor.x + def.offsetX;
    const wz = anchor.z + def.offsetZ;

    const rig = createPlayerRig({
      shirtColor: def.appearance.shirtColor,
      pantsColor: def.appearance.pantsColor,
      skinColor: def.appearance.skinColor,
      hairColor: def.appearance.hairColor,
      backpackColor: def.appearance.backpackColor,
    });
    rig.root.position.set(wx, 0, wz);
    rig.root.rotation.y = def.yaw;
    rig.root.add(makeNpcLabel(def.name, def.role, def.appearance.shirtColor));
    group.add(rig.root);

    instances.push({ def, rig, x: wx, z: wz });
    interactables.push({
      id: `npc-${def.id}`,
      kind: 'npc',
      refId: def.id,
      label: def.name,
      prompt: `Talk to ${def.name}`,
      x: wx,
      y: 0,
      z: wz,
    });
  }

  return { group, instances, interactables };
}
