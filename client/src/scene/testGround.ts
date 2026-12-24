import * as THREE from 'three';
import {
  COLLEGE_LOCATION_CANDIDATE,
  MOVEMENT_CONFIG,
  type BoxObstacle,
  type CircleObstacle,
  type InteractableDef,
} from '@campus-life/shared';

export interface TestGroundWorld {
  group: THREE.Group;
  boxes: BoxObstacle[];
  circles: CircleObstacle[];
  interactables: InteractableDef[];
  skyDome: THREE.Mesh;
}

function createCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createSkyDome(): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(260, 24, 16);
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 16;
  skyCanvas.height = 256;
  const ctx = skyCanvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#4f8fcb');
    grad.addColorStop(0.38, '#95c5e8');
    grad.addColorStop(0.56, '#e9e4d5');
    grad.addColorStop(0.7, '#d9cfc1');
    grad.addColorStop(1.0, '#b7c4b1');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 16, 256);
  }
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false });
  return new THREE.Mesh(skyGeo, skyMat);
}

/**
 * Builds the Phase 1 stylized Bengaluru campus courtyard test ground.
 * Every physical mesh registers matching box/circle colliders so client prediction and future server authority stay in sync.
 */
export function buildTestGround(): TestGroundWorld {
  const group = new THREE.Group();
  const boxes: BoxObstacle[] = [];
  const circles: CircleObstacle[] = [];
  const interactables: InteractableDef[] = [];
  const half = MOVEMENT_CONFIG.worldHalfSize;

  const skyDome = createSkyDome();

  // Tactile procedural grass texture
  const grassTex = createCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#7ea35e';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 2400; i++) {
        const x = (i * 73) % s;
        const y = (i * 137 + Math.floor(i / 20) * 17) % s;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(104, 144, 72, 0.35)' : 'rgba(154, 182, 108, 0.25)';
        ctx.fillRect(x, y, 4, 4);
      }
    },
    18,
    18
  );

  // Tactile paving stone texture
  const stoneTex = createCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#dfd4c1';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(128, 108, 86, 0.24)';
      ctx.lineWidth = 3;
      const step = 64;
      for (let y = 0; y < s; y += step) {
        for (let x = 0; x < s; x += step) {
          const offset = (y / step) % 2 === 0 ? 0 : step / 2;
          ctx.fillStyle = (x + y) % 128 === 0 ? '#e6dcc9' : '#d8ccb7';
          ctx.fillRect((x + offset) % s, y, step - 2, step - 2);
          ctx.strokeRect((x + offset) % s, y, step, step);
        }
      }
    },
    8,
    8
  );

  // Main lawn
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(half * 2 + 40, half * 2 + 40),
    new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.96, metalness: 0.0 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // Distant rolling apron
  const apron = new THREE.Mesh(
    new THREE.CircleGeometry(240, 32),
    new THREE.MeshStandardMaterial({ color: 0x8ea874, roughness: 1 })
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.05;
  group.add(apron);

  // Cross walkways (separate repeat ratios so stone tiles stay square)
  const walkNSTex = stoneTex.clone();
  walkNSTex.repeat.set(1.4, 18);
  walkNSTex.needsUpdate = true;
  const walkEWTex = stoneTex.clone();
  walkEWTex.repeat.set(18, 1.4);
  walkEWTex.needsUpdate = true;

  const plazaMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const walkNS = new THREE.Mesh(
    new THREE.BoxGeometry(8, 0.08, half * 1.9),
    new THREE.MeshStandardMaterial({ map: walkNSTex, roughness: 0.88, metalness: 0.02 })
  );
  walkNS.position.y = 0.015;
  walkNS.receiveShadow = true;
  const walkEW = new THREE.Mesh(
    new THREE.BoxGeometry(half * 1.9, 0.08, 8),
    new THREE.MeshStandardMaterial({ map: walkEWTex, roughness: 0.88, metalness: 0.02 })
  );
  walkEW.position.y = 0.012;
  walkEW.receiveShadow = true;
  group.add(walkNS, walkEW);

  // Central octagonal courtyard plaza
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(12, 12.6, 0.12, 8), plazaMat);
  plaza.position.y = 0.032;
  plaza.receiveShadow = true;
  group.add(plaza);

  // Central planter & fountain feature
  const planterMat = new THREE.MeshStandardMaterial({ color: 0xc97b53, roughness: 0.84 });
  const planter = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.9, 0.72, 12), planterMat);
  planter.position.y = 0.36;
  planter.castShadow = true;
  planter.receiveShadow = true;
  group.add(planter);

  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(2.25, 2.25, 0.1, 12),
    new THREE.MeshStandardMaterial({ color: 0x5c4430, roughness: 1 })
  );
  soil.position.y = 0.7;
  group.add(soil);

  // Feature banyan/gulmohar sculpture tree in the center
  const centerTrunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.44, 3.0, 9),
    new THREE.MeshStandardMaterial({ color: 0x6b4b32, roughness: 0.94 })
  );
  centerTrunk.position.y = 2.0;
  centerTrunk.castShadow = true;
  group.add(centerTrunk);

  const canopyColors = [0x4b8a47, 0x5da052, 0xe06d3c]; // Lush green + Bengaluru gulmohar accent
  const canopyOffsets: Array<[number, number, number, number, number]> = [
    [0, 3.9, 0, 1.95, canopyColors[0]],
    [-1.25, 3.35, 0.65, 1.35, canopyColors[1]],
    [1.25, 3.45, -0.5, 1.38, canopyColors[1]],
    [0.95, 4.15, 0.85, 0.85, canopyColors[2]],
    [-0.9, 4.25, 0.45, 0.72, canopyColors[2]],
    [0.15, 4.65, -0.25, 0.95, canopyColors[1]],
  ];
  for (const [x, y, z, r, color] of canopyOffsets) {
    const puff = new THREE.Mesh(
      new THREE.DodecahedronGeometry(r, 0),
      new THREE.MeshStandardMaterial({ color, roughness: 0.9 })
    );
    puff.position.set(x, y, z);
    puff.castShadow = true;
    group.add(puff);
  }
  circles.push({ id: 'center-planter', label: 'Courtyard Tree', x: 0, z: 0, radius: 2.95 });

  // Perimeter low compound wall / curb
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe6ddd0, roughness: 0.85 });
  const wallThickness = 0.8;
  const wallHeight = 1.15;
  const wallDefs: Array<[number, number, number, number]> = [
    [0, -half, half * 2, wallThickness],
    [0, half, half * 2, wallThickness],
    [-half, 0, wallThickness, half * 2],
    [half, 0, wallThickness, half * 2],
  ];
  for (const [wx, wz, w, d] of wallDefs) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, wallHeight, d), wallMat);
    wall.position.set(wx, wallHeight / 2, wz);
    wall.receiveShadow = true;
    wall.castShadow = true;
    group.add(wall);
  }

  // Architectural massing blocks (placeholder Academic Pavilion & Hostel Block)
  const addBuilding = (
    id: string,
    label: string,
    x: number,
    z: number,
    width: number,
    depth: number,
    height: number,
    wallColor: number,
    trimColor: number
  ) => {
    const bGroup = new THREE.Group();
    bGroup.position.set(x, 0, z);

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.82 })
    );
    body.position.y = height / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    bGroup.add(body);

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.6, 0.55, depth + 0.6),
      new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.72 })
    );
    roof.position.y = height + 0.27;
    roof.castShadow = true;
    bGroup.add(roof);

    // Simple window band strips for architectural scale
    const winMat = new THREE.MeshStandardMaterial({
      color: 0x4b6e82,
      roughness: 0.28,
      metalness: 0.2,
    });
    const floors = Math.max(1, Math.floor(height / 3.4));
    for (let f = 0; f < floors; f++) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(width - 1.8, 1.0, depth + 0.12), winMat);
      strip.position.y = 2.1 + f * 3.2;
      bGroup.add(strip);
    }

    group.add(bGroup);
    boxes.push({
      id,
      label,
      x,
      z,
      halfWidth: width / 2,
      halfDepth: depth / 2,
    });
  };

  addBuilding('academic-block', 'Academic Pavilion (Phase 5)', 0, -32, 26, 12, 11.2, 0xf2e8d8, 0xb85635);
  addBuilding('hostel-block', 'Student Hostel (Phase 5)', -32, -8, 12, 22, 13.6, 0xe8dfd1, 0x3b6e5c);
  addBuilding('food-pavilion', 'Campus Canteen (Phase 5)', 30, -10, 14, 10, 5.4, 0xf4e3cf, 0xc97b32);

  // Interactive Campus Benches around the plaza
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x8d5b34, roughness: 0.8 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x383d3f, roughness: 0.5, metalness: 0.45 });
  const benchPositions: Array<{ id: string; x: number; z: number; yaw: number; label: string }> = [
    { id: 'bench-south', x: -5.2, z: 7.4, yaw: Math.PI, label: 'South Courtyard Bench' },
    { id: 'bench-north', x: 5.2, z: -7.4, yaw: 0, label: 'North Courtyard Bench' },
    { id: 'bench-east', x: 7.8, z: 4.5, yaw: -Math.PI / 2, label: 'East Lawn Bench' },
    { id: 'bench-west', x: -7.8, z: -4.5, yaw: Math.PI / 2, label: 'West Lawn Bench' },
  ];

  for (const b of benchPositions) {
    const bench = new THREE.Group();
    bench.position.set(b.x, 0, b.z);
    bench.rotation.y = b.yaw;

    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 0.62), woodMat);
    seat.position.y = 0.48;
    seat.castShadow = true;
    seat.receiveShadow = true;
    bench.add(seat);

    const backrest = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.46, 0.08), woodMat);
    backrest.position.set(0, 0.78, -0.26);
    backrest.rotation.x = -0.15;
    backrest.castShadow = true;
    bench.add(backrest);

    const legGeo = new THREE.BoxGeometry(0.1, 0.48, 0.52);
    const legL = new THREE.Mesh(legGeo, ironMat);
    legL.position.set(-0.85, 0.24, 0);
    const legR = new THREE.Mesh(legGeo, ironMat);
    legR.position.set(0.85, 0.24, 0);
    bench.add(legL, legR);

    group.add(bench);
    const rotatedHalfW = Math.abs(Math.sin(b.yaw)) > 0.5 ? 0.38 : 1.05;
    const rotatedHalfD = Math.abs(Math.sin(b.yaw)) > 0.5 ? 1.05 : 0.38;
    boxes.push({ id: b.id, label: b.label, x: b.x, z: b.z, halfWidth: rotatedHalfW, halfDepth: rotatedHalfD });
    interactables.push({
      id: b.id,
      kind: 'seat',
      label: b.label,
      prompt: 'Sit on bench',
      x: b.x,
      y: 0,
      z: b.z,
      seatYaw: b.yaw,
    });
  }

  // Interactive Campus Noticeboard near spawn
  const boardX = 5.4;
  const boardZ = 10.6;
  const boardGroup = new THREE.Group();
  boardGroup.position.set(boardX, 0, boardZ);
  boardGroup.rotation.y = -0.35;

  const postL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 0.14), ironMat);
  postL.position.set(-0.9, 1.1, 0);
  const postR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 0.14), ironMat);
  postR.position.set(0.9, 1.1, 0);
  const boardPanel = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 1.25, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x3b6e5c, roughness: 0.78 })
  );
  boardPanel.position.set(0, 1.65, 0);
  boardPanel.castShadow = true;

  const noticeCanvas = document.createElement('canvas');
  noticeCanvas.width = 512;
  noticeCanvas.height = 300;
  const nctx = noticeCanvas.getContext('2d');
  if (nctx) {
    nctx.fillStyle = '#fbf6ec';
    nctx.fillRect(0, 0, 512, 300);
    nctx.fillStyle = '#b85635';
    nctx.fillRect(0, 0, 512, 58);
    nctx.fillStyle = '#ffffff';
    nctx.font = 'bold 28px sans-serif';
    nctx.fillText('CAMPUS NOTICE', 132, 39);
    nctx.fillStyle = '#2d241c';
    nctx.font = 'bold 24px sans-serif';
    nctx.fillText('Phase 1: Test Ground', 36, 108);
    nctx.font = '20px sans-serif';
    nctx.fillText('• WASD + Shift to run', 36, 152);
    nctx.fillText('• Press E on benches & board', 36, 188);
    nctx.fillText('• Phase 2: Real OSM Map', 36, 224);
    nctx.fillStyle = '#6f5c49';
    nctx.fillText('  (awaiting coord confirmation)', 36, 256);
  }
  const noticeTex = new THREE.CanvasTexture(noticeCanvas);
  noticeTex.colorSpace = THREE.SRGBColorSpace;
  const noticeFace = new THREE.Mesh(
    new THREE.PlaneGeometry(1.88, 1.05),
    new THREE.MeshStandardMaterial({ map: noticeTex, roughness: 0.75 })
  );
  noticeFace.position.set(0, 1.65, 0.068);
  boardGroup.add(postL, postR, boardPanel, noticeFace);
  group.add(boardGroup);

  boxes.push({ id: 'noticeboard', label: 'Campus Noticeboard', x: boardX, z: boardZ, halfWidth: 1.05, halfDepth: 0.35 });
  interactables.push({
    id: 'noticeboard',
    kind: 'info',
    label: 'Campus Noticeboard',
    prompt: 'Read noticeboard',
    x: boardX,
    y: 0,
    z: boardZ,
    description: `Phase 1 test ground is live! Next up is Phase 2: downloading the real 5 km OpenStreetMap area around ${COLLEGE_LOCATION_CANDIDATE.name}.`,
  });

  // Instanced stylized perimeter trees for performance
  const treeCoords: Array<[number, number, number]> = [
    [-16, -16, 1.15],
    [16, -16, 1.0],
    [-16, 16, 1.1],
    [16, 16, 1.25],
    [-26, 22, 1.3],
    [26, 24, 1.2],
    [-22, -26, 1.05],
    [24, -28, 1.15],
    [-40, 18, 1.4],
    [40, 16, 1.35],
    [-42, -32, 1.25],
    [42, -32, 1.3],
    [-14, 34, 1.1],
    [14, 34, 1.05],
    [0, 38, 1.25],
    [-34, 38, 1.15],
    [34, 38, 1.2],
  ];

  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.8, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6c4c34, roughness: 0.94 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
  trunks.castShadow = true;
  trunks.receiveShadow = true;

  const crownGeo = new THREE.DodecahedronGeometry(1.75, 0);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x4f8d49, roughness: 0.88 });
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeCoords.length);
  crowns.castShadow = true;

  const dummy = new THREE.Object3D();
  treeCoords.forEach(([tx, tz, scale], i) => {
    dummy.position.set(tx, 1.4 * scale, tz);
    dummy.scale.set(scale, scale, scale);
    dummy.rotation.y = (i * 1.1) % (Math.PI * 2);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, 3.6 * scale, tz);
    dummy.scale.set(scale * 1.05, scale * 0.92, scale * 1.05);
    dummy.updateMatrix();
    crowns.setMatrixAt(i, dummy.matrix);

    circles.push({ id: `tree-${i}`, x: tx, z: tz, radius: 0.42 * scale });
  });
  group.add(trunks, crowns);

  // Streetlamp posts along north-south walkway
  const lampCoords: Array<[number, number]> = [
    [-4.8, 18],
    [4.8, 18],
    [-4.8, -18],
    [4.8, -18],
    [-18, -4.8],
    [18, 4.8],
  ];
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff0c8,
    emissive: 0xffd27d,
    emissiveIntensity: 0.35,
    roughness: 0.25,
  });
  for (let i = 0; i < lampCoords.length; i++) {
    const [lx, lz] = lampCoords[i];
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 4.4, 8), ironMat);
    pole.position.set(lx, 2.2, lz);
    pole.castShadow = true;
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), bulbMat);
    globe.position.set(lx, 4.5, lz);
    group.add(pole, globe);
    circles.push({ id: `lamp-${i}`, x: lx, z: lz, radius: 0.2 });
  }

  // Subtle calibration distance markers south along the walkway (10m, 20m, 30m)
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xe2712d, roughness: 0.6 });
  for (const dist of [20, 30]) {
    const coneL = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.68, 8), coneMat);
    coneL.position.set(-3.2, 0.34, dist);
    coneL.castShadow = true;
    const coneR = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.68, 8), coneMat);
    coneR.position.set(3.2, 0.34, dist);
    coneR.castShadow = true;
    group.add(coneL, coneR);
  }

  return { group, boxes, circles, interactables, skyDome };
}
