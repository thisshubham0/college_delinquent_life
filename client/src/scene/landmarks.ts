import * as THREE from 'three';
import {
  SHOWROOM_CARS,
  type FastTravelPoint,
  type InteractableDef,
  type ShowroomCar,
} from '@campus-life/shared';

function makeSignTexture(title: string, subtitle: string, bgHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 140;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, 512, 140);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 124);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(title, 256, 62);
    ctx.fillStyle = 'rgba(255,248,236,0.92)';
    ctx.font = '22px sans-serif';
    ctx.fillText(subtitle, 256, 102);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addSignBoard(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  title: string,
  subtitle: string,
  bgHex: string,
  yaw = 0
): void {
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, 0.14),
    new THREE.MeshStandardMaterial({ map: makeSignTexture(title, subtitle, bgHex), roughness: 0.65 })
  );
  board.position.set(x, y, z);
  board.rotation.y = yaw;
  parent.add(board);
}

function buildFoodStall(
  title: string,
  subtitle: string,
  awningHex: number,
  signBg: string,
  glowMats: THREE.MeshStandardMaterial[]
): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x8d5b34, roughness: 0.85 });
  const counterMat = new THREE.MeshStandardMaterial({ color: 0xf0e4d0, roughness: 0.65 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x35393c, roughness: 0.5, metalness: 0.4 });
  const awningMat = new THREE.MeshStandardMaterial({ color: awningHex, roughness: 0.72 });

  // Base counter
  const counter = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.05, 1.9), woodMat);
  counter.position.set(0, 0.525, 0);
  counter.castShadow = true;
  counter.receiveShadow = true;
  g.add(counter);

  const top = new THREE.Mesh(new THREE.BoxGeometry(4.85, 0.12, 2.15), counterMat);
  top.position.set(0, 1.08, 0);
  g.add(top);

  // Corner posts
  for (const px of [-2.1, 2.1]) {
    for (const pz of [-0.75, 0.75]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.8, 0.14), darkMat);
      post.position.set(px, 1.4, pz);
      post.castShadow = true;
      g.add(post);
    }
  }

  // Slanted awning roof
  const awning = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.18, 2.8), awningMat);
  awning.position.set(0, 2.9, 0.15);
  awning.rotation.x = 0.14;
  awning.castShadow = true;
  g.add(awning);

  // Hanging sign
  addSignBoard(g, 0, 3.45, 1.15, 4.1, 0.86, title, subtitle, signBg, 0);

  // Warm string light bulbs
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c8,
    emissive: 0xffc663,
    emissiveIntensity: 0.5,
    roughness: 0.2,
  });
  glowMats.push(bulbMat);
  for (const bx of [-1.8, -0.9, 0, 0.9, 1.8]) {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), bulbMat);
    bulb.position.set(bx, 2.55, 1.25);
    g.add(bulb);
  }

  // Counter props (coffee urn & snack plates)
  const urn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.25, 0.55, 10),
    new THREE.MeshStandardMaterial({ color: 0xd0a24a, metalness: 0.7, roughness: 0.25 })
  );
  urn.position.set(-1.1, 1.42, -0.15);
  const plate1 = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.24, 0.08, 10),
    new THREE.MeshStandardMaterial({ color: 0xfbf7ee, roughness: 0.5 })
  );
  plate1.position.set(0.4, 1.18, 0.1);
  const plate2 = plate1.clone();
  plate2.position.set(1.2, 1.18, -0.1);
  g.add(urn, plate1, plate2);

  return g;
}

function buildLowPolyCar(car: ShowroomCar): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: car.color,
    roughness: 0.28,
    metalness: 0.42,
  });
  const cabinMat = new THREE.MeshStandardMaterial({
    color: 0x263442,
    roughness: 0.16,
    metalness: 0.65,
  });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.85 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xdcdcdc, metalness: 0.7, roughness: 0.3 });
  const lightMat = new THREE.MeshStandardMaterial({ color: car.accent, emissive: car.accent, emissiveIntensity: 0.5 });

  // Plinth
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(2.6, 2.75, 0.22, 24),
    new THREE.MeshStandardMaterial({ color: 0xebe6dd, roughness: 0.55 })
  );
  plinth.position.y = 0.11;
  plinth.receiveShadow = true;
  g.add(plinth);

  const carBody = new THREE.Group();
  carBody.position.y = 0.22;

  // Lower chassis
  const lower = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.62, 4.1), bodyMat);
  lower.position.y = 0.58;
  lower.castShadow = true;
  carBody.add(lower);

  // Cabin height differs slightly by car category
  const cabinH = car.id === 'nandi_suv' ? 0.68 : 0.5;
  const cabinZ = car.id === 'nandi_suv' ? -0.15 : -0.2;
  const cabinLen = car.id === 'nandi_suv' ? 2.4 : 2.05;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.66, cabinH, cabinLen), cabinMat);
  cabin.position.set(0, 0.89 + cabinH * 0.45, cabinZ);
  cabin.castShadow = true;
  carBody.add(cabin);

  // Wheels
  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.3, 10);
  rimGeo.rotateZ(Math.PI / 2);
  for (const wx of [-0.96, 0.96]) {
    for (const wz of [-1.25, 1.25]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 0.36, wz);
      const r = new THREE.Mesh(rimGeo, rimMat);
      r.position.set(wx, 0.36, wz);
      carBody.add(w, r);
    }
  }

  // Headlight bar
  const hl = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 0.08), lightMat);
  hl.position.set(0, 0.62, 2.04);
  carBody.add(hl);

  g.add(carBody);
  return g;
}

export interface LandmarksResult {
  group: THREE.Group;
  interactables: InteractableDef[];
  glowMaterials: THREE.MeshStandardMaterial[];
}

export const SHOWROOM_OFFSET_X = -8.0;
export const SHOWROOM_OFFSET_Z = -9.5;
export const SHOWROOM_DECK_OFFSET_Z = -3.5;

export function buildCampusLandmarks(fastTravel: readonly FastTravelPoint[]): LandmarksResult {
  const group = new THREE.Group();
  const interactables: InteractableDef[] = [];
  const glowMaterials: THREE.MeshStandardMaterial[] = [];

  const college = fastTravel.find((f) => f.id === 'college');
  const hostel = fastTravel.find((f) => f.id === 'hostel');
  const food = fastTravel.find((f) => f.id === 'food-street');
  const showroom = fastTravel.find((f) => f.id === 'showroom-hub');

  // 1. HOSTEL ROOM (open-air cutaway diorama room so camera never clips a ceiling!)
  if (hostel) {
    const hx = hostel.x;
    const hz = hostel.z;
    const room = new THREE.Group();
    room.position.set(hx, 0, hz);

    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(10.5, 0.18, 9.5),
      new THREE.MeshStandardMaterial({ color: 0xd9c2a3, roughness: 0.78 })
    );
    floor.position.y = 0.09;
    floor.receiveShadow = true;
    room.add(floor);

    const rug = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.04, 3.2),
      new THREE.MeshStandardMaterial({ color: 0x3b6e5c, roughness: 0.95 })
    );
    rug.position.set(0, 0.2, 0.4);
    room.add(rug);

    // Low cutaway back & side walls (open south/east for effortless walk-out!)
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xf4ece0, roughness: 0.85 });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(10.5, 2.7, 0.26), wallMat);
    backWall.position.set(0, 1.44, -4.62);
    backWall.castShadow = true;
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.26, 2.7, 9.5), wallMat);
    leftWall.position.set(-5.12, 1.44, 0);
    leftWall.castShadow = true;
    room.add(backWall, leftWall);

    addSignBoard(room, 0, 2.45, -4.4, 4.4, 0.86, 'HOSTEL ROOM 204', 'Press E on bed to rest', '#2e6f56', 0);

    // Bed (interactable: rest)
    const bedX = -3.1;
    const bedZ = -2.4;
    const bedFrame = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.42, 3.1),
      new THREE.MeshStandardMaterial({ color: 0x7a4e2d, roughness: 0.8 })
    );
    bedFrame.position.set(bedX, 0.39, bedZ);
    bedFrame.castShadow = true;
    const mattress = new THREE.Mesh(
      new THREE.BoxGeometry(1.94, 0.28, 2.9),
      new THREE.MeshStandardMaterial({ color: 0xfaf6ee, roughness: 0.9 })
    );
    mattress.position.set(bedX, 0.68, bedZ);
    const blanket = new THREE.Mesh(
      new THREE.BoxGeometry(1.98, 0.16, 1.85),
      new THREE.MeshStandardMaterial({ color: 0xc85a32, roughness: 0.88 })
    );
    blanket.position.set(bedX, 0.82, bedZ + 0.5);
    const pillow = new THREE.Mesh(
      new THREE.BoxGeometry(1.25, 0.16, 0.55),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 })
    );
    pillow.position.set(bedX, 0.88, bedZ - 1.0);
    room.add(bedFrame, mattress, blanket, pillow);

    interactables.push({
      id: 'hostel-bed',
      kind: 'bed',
      label: 'Hostel Bed',
      prompt: 'Sleep / Restore Energy',
      x: hx + bedX,
      y: 0,
      z: hz + bedZ + 1.2,
    });

    // Study desk + laptop
    const deskX = 2.1;
    const deskZ = -3.2;
    const desk = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.12, 1.1),
      new THREE.MeshStandardMaterial({ color: 0x8d5b34, roughness: 0.78 })
    );
    desk.position.set(deskX, 0.86, deskZ);
    const deskLegL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.78, 0.95), new THREE.MeshStandardMaterial({ color: 0x35393c }));
    deskLegL.position.set(deskX - 0.95, 0.45, deskZ);
    const deskLegR = deskLegL.clone();
    deskLegR.position.x = deskX + 0.95;
    const laptop = new THREE.Mesh(
      new THREE.BoxGeometry(0.75, 0.05, 0.5),
      new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.5, roughness: 0.35 })
    );
    laptop.position.set(deskX, 0.94, deskZ);
    const screen = new THREE.Mesh(
      new THREE.BoxGeometry(0.75, 0.48, 0.04),
      new THREE.MeshStandardMaterial({ color: 0x90cdf4, emissive: 0x3b82f6, emissiveIntensity: 0.35 })
    );
    screen.position.set(deskX, 1.18, deskZ - 0.24);
    room.add(desk, deskLegL, deskLegR, laptop, screen);

    interactables.push({
      id: 'hostel-desk',
      kind: 'class',
      label: 'Study Desk',
      prompt: 'Check-in / Study Notes (+XP)',
      x: hx + deskX,
      y: 0,
      z: hz + deskZ + 1.0,
    });

    // Sunrise Hostel Kiosk right outside room
    const kiosk = buildFoodStall('SUNRISE KIOSK', 'Coffee, snacks & notebook', 0x2e6f56, '#235240', glowMaterials);
    kiosk.position.set(hx + 8.4, 0, hz + 2.0);
    kiosk.rotation.y = -Math.PI * 0.5;
    group.add(room, kiosk);

    interactables.push({
      id: 'shop-campus-store',
      kind: 'shop',
      refId: 'campus-store',
      label: 'Sunrise Hostel Kiosk',
      prompt: 'Open Sunrise Kiosk Menu',
      x: hx + 6.4,
      y: 0,
      z: hz + 2.0,
    });
  }

  // 2. S-VYASA CAMPUS (Canteen Stall + Classroom Check-in Podium)
  if (college) {
    const cx = college.x;
    const cz = college.z;

    const canteen = buildFoodStall('GLOBAL BITE', 'S-VYASA Campus Canteen', 0xc85a32, '#9c3f1e', glowMaterials);
    canteen.position.set(cx + 8.2, 0, cz - 4.0);
    canteen.rotation.y = -0.35;
    group.add(canteen);

    interactables.push({
      id: 'shop-canteen',
      kind: 'shop',
      refId: 'canteen',
      label: 'Global Bite Canteen',
      prompt: 'Open Canteen Menu',
      x: cx + 6.6,
      y: 0,
      z: cz - 2.3,
    });

    // Classroom Attendance Podium
    const podiumGroup = new THREE.Group();
    podiumGroup.position.set(cx - 7.5, 0, cz - 4.2);
    const podBase = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.25, 1.8),
      new THREE.MeshStandardMaterial({ color: 0xe2d4c0, roughness: 0.7 })
    );
    podBase.position.y = 0.125;
    const podTop = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 1.25, 0.7),
      new THREE.MeshStandardMaterial({ color: 0x3b6e5c, roughness: 0.7 })
    );
    podTop.position.y = 0.85;
    podTop.castShadow = true;
    podiumGroup.add(podBase, podTop);
    addSignBoard(podiumGroup, 0, 2.25, -0.3, 3.6, 0.82, 'S-VYASA CLASSROOM', 'Press E to attend class', '#b85635', 0.25);
    group.add(podiumGroup);

    interactables.push({
      id: 'svyasa-classroom',
      kind: 'class',
      label: 'S-VYASA Academic Block',
      prompt: 'Attend Class (+Attendance, +XP)',
      x: cx - 6.8,
      y: 0,
      z: cz - 2.8,
    });
  }

  // 3. FOOD STREET (two lively evening stalls)
  if (food) {
    const fx = food.x;
    const fz = food.z;
    const stallA = buildFoodStall('CHAI ADDA', 'Masala chai, samosa & rolls', 0xd4821f, '#9b590c', glowMaterials);
    stallA.position.set(fx - 4.5, 0, fz - 4.2);
    stallA.rotation.y = 0.25;

    const stallB = buildFoodStall('FILTER KAAPI', 'Crispy dosa & hot idli', 0xc85a32, '#923a1a', glowMaterials);
    stallB.position.set(fx + 4.8, 0, fz - 4.0);
    stallB.rotation.y = -0.25;

    group.add(stallA, stallB);

    interactables.push({
      id: 'shop-food-street-a',
      kind: 'shop',
      refId: 'food-street',
      label: 'RR Nagar Chai Adda',
      prompt: 'Open Food Street Menu',
      x: fx - 3.6,
      y: 0,
      z: fz - 2.1,
    });
    interactables.push({
      id: 'shop-food-street-b',
      kind: 'shop',
      refId: 'canteen',
      label: 'Filter Kaapi Corner',
      prompt: 'Open Dosa & Kaapi Menu',
      x: fx + 4.0,
      y: 0,
      z: fz - 2.0,
    });
  }

  // 4. CAR SHOWROOM (walk-in display pavilion — viewing only, no driving in v1!)
  if (showroom) {
    // Nudged west/north into the cleared corridor between OSM buildings b989277812, b348193268, and b1286468250
    const sx = showroom.x + SHOWROOM_OFFSET_X;
    const sz = showroom.z + SHOWROOM_OFFSET_Z;
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(20, 0.16, 11),
      new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.45, metalness: 0.12 })
    );
    deck.position.set(sx, 0.08, sz + SHOWROOM_DECK_OFFSET_Z);
    deck.receiveShadow = true;
    group.add(deck);

    addSignBoard(
      group,
      sx,
      4.4,
      sz - 8.8,
      7.4,
      1.1,
      'VAYU MOTORS STUDIO',
      'Walk-in Display · Viewing Only',
      '#244d73',
      0
    );

    const offsets = [-6.2, 0, 6.2];
    SHOWROOM_CARS.forEach((car, i) => {
      const carMesh = buildLowPolyCar(car);
      carMesh.position.set(sx + offsets[i], 0.16, sz - 3.4);
      carMesh.rotation.y = i === 0 ? 0.35 : i === 2 ? -0.35 : 0.05;
      group.add(carMesh);

      interactables.push({
        id: `car-${car.id}`,
        kind: 'car',
        refId: car.id,
        label: `${car.brand} ${car.name}`,
        prompt: `Inspect ${car.name}`,
        x: sx + offsets[i],
        y: 0,
        z: sz - 0.6,
      });
    });
  }

  return { group, interactables, glowMaterials };
}
