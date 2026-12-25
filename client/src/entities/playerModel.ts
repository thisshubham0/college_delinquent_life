import * as THREE from 'three';
import {
  getOutfitColors,
  hexStringToInt,
  type AvatarConfig,
  type HairStyleId,
  type PlayerAction,
} from '@campus-life/shared';

export interface PlayerRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  updateAnimation: (action: PlayerAction, dt: number) => void;
  applyAppearance: (config: AvatarConfig, faceUrl?: string | null) => void;
}

export interface PlayerAppearance {
  skinColor?: number;
  shirtColor?: number;
  pantsColor?: number;
  hairColor?: number;
  backpackColor?: number;
}

/**
 * Builds a stylized rigged low-poly student avatar using pure Three.js geometry.
 * Supports swapping skin tone, hair style/color, outfit, and mounting a cropped
 * MediaPipe face texture onto the front face plate without changing proportions or skills.
 */
export function createPlayerRig(appearance: PlayerAppearance = {}): PlayerRig {
  const skinMat = new THREE.MeshStandardMaterial({
    color: appearance.skinColor ?? 0xd8a37c,
    roughness: 0.72,
    metalness: 0.02,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: appearance.shirtColor ?? 0xc85a32,
    roughness: 0.78,
    metalness: 0.04,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xf4efe6,
    roughness: 0.8,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: appearance.pantsColor ?? 0x2f3c4f,
    roughness: 0.86,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: 0xf1ece4,
    roughness: 0.6,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: appearance.hairColor ?? 0x231b17,
    roughness: 0.9,
  });
  const bagMat = new THREE.MeshStandardMaterial({
    color: appearance.backpackColor ?? 0x3b6e5c,
    roughness: 0.82,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x1e1a18,
    roughness: 0.35,
  });

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Soft contact shadow disk right on the ground
  const shadowGeo = new THREE.CircleGeometry(0.42, 24);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x1e241c,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.02;
  root.add(contactShadow);

  const makeLeg = (xOffset: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(xOffset, 0.78, 0);

    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.44, 0.22), pantsMat);
    upper.position.y = -0.22;
    upper.castShadow = true;
    pivot.add(upper);

    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.3, 0.19), pantsMat);
    lower.position.y = -0.56;
    lower.castShadow = true;
    pivot.add(lower);

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.31), shoeMat);
    shoe.position.set(0, -0.72, 0.05);
    shoe.castShadow = true;
    pivot.add(shoe);

    return pivot;
  };

  const leftLeg = makeLeg(-0.13);
  const rightLeg = makeLeg(0.13);
  body.add(leftLeg, rightLeg);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.58, 0.28), shirtMat);
  torso.position.y = 1.07;
  torso.castShadow = true;
  torso.receiveShadow = true;
  body.add(torso);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.295), accentMat);
  stripe.position.y = 1.24;
  body.add(stripe);

  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.42, 0.16), bagMat);
  backpack.position.set(0, 1.08, -0.2);
  backpack.castShadow = true;
  body.add(backpack);

  const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.05), accentMat);
  pocket.position.set(0, 0.99, -0.29);
  body.add(pocket);

  const makeArm = (xOffset: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(xOffset, 1.31, 0);

    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.17), shirtMat);
    sleeve.position.y = -0.15;
    sleeve.castShadow = true;
    pivot.add(sleeve);

    const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.24, 0.13), skinMat);
    forearm.position.y = -0.41;
    forearm.castShadow = true;
    pivot.add(forearm);

    return pivot;
  };

  const leftArm = makeArm(-0.33);
  const rightArm = makeArm(0.33);
  body.add(leftArm, rightArm);

  // Head
  const head = new THREE.Group();
  head.position.set(0, 1.4, 0);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.1, 10), skinMat);
  neck.position.y = 0.02;
  head.add(neck);

  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.32), skinMat);
  skull.position.y = 0.22;
  skull.castShadow = true;
  head.add(skull);

  // Preset stylized face features (hidden when a custom photo face texture is mounted)
  const cartoonFace = new THREE.Group();
  const leftEye = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.02), eyeMat);
  leftEye.position.set(-0.08, 0.24, 0.16);
  const rightEye = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.02), eyeMat);
  rightEye.position.set(0.08, 0.24, 0.16);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.02), hairMat);
  mouth.position.set(0, 0.145, 0.16);
  cartoonFace.add(leftEye, rightEye, mouth);
  head.add(cartoonFace);

  // Custom MediaPipe face plate mounted flush on +Z front face
  const facePlateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.0,
    transparent: true,
  });
  const facePlate = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.31), facePlateMat);
  facePlate.position.set(0, 0.215, 0.163);
  facePlate.visible = false;
  head.add(facePlate);

  // Swappable hair style groups
  const hairGroups: Record<HairStyleId, THREE.Group> = {
    short: new THREE.Group(),
    parted: new THREE.Group(),
    bob: new THREE.Group(),
    ponytail: new THREE.Group(),
    cap: new THREE.Group(),
  };

  // short
  const sTop = new THREE.Mesh(new THREE.BoxGeometry(0.365, 0.12, 0.35), hairMat);
  sTop.position.set(0, 0.37, -0.01);
  const sBack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.09), hairMat);
  sBack.position.set(0, 0.25, -0.15);
  hairGroups.short.add(sTop, sBack);

  // parted
  const pTop = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.14, 0.36), hairMat);
  pTop.position.set(0, 0.38, 0);
  const pSweep = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.09), hairMat);
  pSweep.position.set(-0.07, 0.34, 0.155);
  const pBack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.22, 0.09), hairMat);
  pBack.position.set(0, 0.24, -0.15);
  hairGroups.parted.add(pTop, pSweep, pBack);

  // bob
  const bTop = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.37), hairMat);
  bTop.position.set(0, 0.37, -0.01);
  const bLeft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 0.31), hairMat);
  bLeft.position.set(-0.18, 0.21, -0.02);
  const bRight = bLeft.clone();
  bRight.position.x = 0.18;
  const bBack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.3, 0.1), hairMat);
  bBack.position.set(0, 0.21, -0.16);
  hairGroups.bob.add(bTop, bLeft, bRight, bBack);

  // ponytail
  const ptTop = sTop.clone();
  const ptBack = sBack.clone();
  const ptTail = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.28, 8), hairMat);
  ptTail.position.set(0, 0.22, -0.24);
  ptTail.rotation.x = 0.25;
  hairGroups.ponytail.add(ptTop, ptBack, ptTail);

  // cap
  const capMat = new THREE.MeshStandardMaterial({ color: 0x2f3c4f, roughness: 0.72 });
  const cCrown = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.36), capMat);
  cCrown.position.set(0, 0.39, 0);
  const cBrim = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.18), capMat);
  cBrim.position.set(0, 0.33, 0.21);
  hairGroups.cap.add(cCrown, cBrim);

  Object.entries(hairGroups).forEach(([id, g]) => {
    g.visible = id === 'short';
    head.add(g);
  });

  body.add(head);

  let phase = 0;
  let currentFaceTex: THREE.Texture | null = null;
  let appliedFaceUrl = '';
  const texLoader = new THREE.TextureLoader();
  texLoader.setCrossOrigin('anonymous');

  function clearFaceTexture(): void {
    if (currentFaceTex) {
      currentFaceTex.dispose();
      currentFaceTex = null;
    }
    facePlateMat.map = null;
    facePlateMat.needsUpdate = true;
    facePlate.visible = false;
    cartoonFace.visible = true;
    appliedFaceUrl = '';
  }

  function applyAppearance(config: AvatarConfig, faceUrl?: string | null): void {
    skinMat.color.setHex(hexStringToInt(config.skinTone, 0xd8a37c));
    hairMat.color.setHex(hexStringToInt(config.hairColor, 0x231b17));
    const outfit = getOutfitColors(config.outfitId);
    shirtMat.color.setHex(outfit.shirtHex);
    bagMat.color.setHex(outfit.bagHex);

    Object.entries(hairGroups).forEach(([id, g]) => {
      g.visible = id === config.hairStyle;
    });

    const urlToUse = faceUrl !== undefined ? faceUrl : config.signedFaceUrl;
    if (!urlToUse) {
      clearFaceTexture();
      return;
    }
    if (urlToUse === appliedFaceUrl) return;
    appliedFaceUrl = urlToUse;

    texLoader.load(
      urlToUse,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        if (currentFaceTex) currentFaceTex.dispose();
        currentFaceTex = tex;
        facePlateMat.map = tex;
        facePlateMat.needsUpdate = true;
        facePlate.visible = true;
        cartoonFace.visible = false;
      },
      undefined,
      () => {
        clearFaceTexture();
      }
    );
  }

  function updateAnimation(action: PlayerAction, dt: number): void {
    const smooth = Math.min(1, dt * 12);

    if (action === 'walk' || action === 'run') {
      const freq = action === 'run' ? 12.5 : 7.8;
      const swing = action === 'run' ? 0.85 : 0.48;
      const armSwing = action === 'run' ? 0.92 : 0.44;
      const bob = action === 'run' ? 0.065 : 0.032;
      phase += dt * freq;

      leftLeg.rotation.x = Math.sin(phase) * swing;
      rightLeg.rotation.x = -Math.sin(phase) * swing;
      leftArm.rotation.x = -Math.sin(phase) * armSwing;
      rightArm.rotation.x = Math.sin(phase) * armSwing;
      body.position.y = Math.abs(Math.sin(phase)) * bob;
      body.rotation.x = action === 'run' ? 0.14 : 0.04;
      head.rotation.x = action === 'run' ? -0.08 : 0;
    } else if (action === 'sit') {
      phase += dt * 1.4;
      contactShadow.visible = false;
      leftLeg.rotation.x += (-Math.PI / 2 - leftLeg.rotation.x) * smooth;
      rightLeg.rotation.x += (-Math.PI / 2 - rightLeg.rotation.x) * smooth;
      leftArm.rotation.x += (-0.32 - leftArm.rotation.x) * smooth;
      rightArm.rotation.x += (-0.32 - rightArm.rotation.x) * smooth;
      body.position.y += (-0.34 - body.position.y) * smooth;
      body.rotation.x += (0 - body.rotation.x) * smooth;
      head.rotation.x += (Math.sin(phase) * 0.025 - head.rotation.x) * smooth;
    } else {
      contactShadow.visible = true;
      phase += dt * 2.1;
      leftLeg.rotation.x += (0 - leftLeg.rotation.x) * smooth;
      rightLeg.rotation.x += (0 - rightLeg.rotation.x) * smooth;
      leftArm.rotation.x += (Math.sin(phase) * 0.035 - leftArm.rotation.x) * smooth;
      rightArm.rotation.x += (-Math.sin(phase) * 0.035 - rightArm.rotation.x) * smooth;
      body.position.y += (Math.sin(phase) * 0.014 - body.position.y) * smooth;
      body.rotation.x += (0 - body.rotation.x) * smooth;
      head.rotation.x += (Math.sin(phase * 0.7) * 0.02 - head.rotation.x) * smooth;
    }
  }

  return {
    root,
    body,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    updateAnimation,
    applyAppearance,
  };
}
