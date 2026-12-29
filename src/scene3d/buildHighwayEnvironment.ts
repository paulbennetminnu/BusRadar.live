import * as THREE from 'three';

export type HighwayMood = 'day' | 'dusk' | 'night';

export interface HighwayEnvironmentRig {
  setMood: (mood: HighwayMood) => void;
  setRoadScroll: (distanceM: number) => void;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates a crisp Indian multi-lane highway asphalt texture:
 * - Solid white line along the median (left) edge
 * - Dashed white lane divider down the middle
 * - Crisp solid yellow shoulder line along the right edge
 * - Subtle matte aggregate grain (zero diagonal striping)
 */
function createHighwayAsphaltTexture(
  mood: HighwayMood,
  maxAnisotropy: number,
  withYellowEdge: boolean
): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const baseHex = mood === 'day' ? '#434a54' : mood === 'dusk' ? '#363e4a' : '#202631';
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  // Subtle deterministic aggregate grain
  const rand = seededRand(withYellowEdge ? 77419 : 33107);
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rand() * w);
    const y = Math.floor(rand() * h);
    const light = rand() > 0.5;
    ctx.fillStyle = light
      ? mood === 'night'
        ? 'rgba(255,255,255,0.025)'
        : 'rgba(255,255,255,0.04)'
      : 'rgba(0,0,0,0.075)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle tire wear tracks along the two lanes
  for (const laneCenter of [w * 0.27, w * 0.72]) {
    for (const offset of [-w * 0.08, w * 0.08]) {
      const tx = laneCenter + offset;
      const g = ctx.createLinearGradient(tx - 24, 0, tx + 24, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, mood === 'night' ? 'rgba(0,0,0,0.18)' : 'rgba(10,14,22,0.18)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(tx - 24, 0, 48, h);
    }
  }

  // Left median edge solid white line
  ctx.fillStyle = mood === 'night' ? 'rgba(226,232,240,0.78)' : 'rgba(241,245,249,0.92)';
  ctx.fillRect(14, 0, 10, h);

  // Center dashed white lane divider
  ctx.fillStyle = mood === 'night' ? 'rgba(226,232,240,0.82)' : 'rgba(248,250,252,0.95)';
  ctx.fillRect(w * 0.5 - 5, 24, 10, 180);
  ctx.fillRect(w * 0.5 - 5, 280, 10, 180);

  // Right shoulder line (yellow on main carriageway like Indian NH expressways)
  if (withYellowEdge) {
    ctx.fillStyle = mood === 'night' ? '#d4a62a' : '#eab308';
    ctx.fillRect(w - 26, 0, 12, h);
  } else {
    ctx.fillStyle = mood === 'night' ? 'rgba(226,232,240,0.75)' : 'rgba(241,245,249,0.9)';
    ctx.fillRect(w - 24, 0, 10, h);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an authentic green Indian National Highway overhead gantry sign texture.
 */
function createGantrySignTexture(
  highwayLabel: string,
  destinationName: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = 1024;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#0d5e43';
  ctx.fillRect(0, 0, w, h);

  // Crisp outer white border
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.92)';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, w - 28, h - 28);

  // Subtle horizontal divider
  ctx.fillStyle = 'rgba(248, 250, 252, 0.25)';
  ctx.fillRect(36, h / 2 - 2, w - 72, 4);

  const cleanHwy = (highwayLabel || 'Highway').slice(0, 22);
  const cleanDest = (destinationName || 'Expressway').slice(0, 22);

  // Row 1: upward arrow + highway name
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 58px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(`↑   ${cleanHwy}`, 56, h * 0.29, w - 116);

  // Row 2: upward arrow + destination name
  ctx.fillStyle = '#e2f5ec';
  ctx.font = 'bold 52px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`↑   ${cleanDest}`, 56, h * 0.72, w - 116);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a gentle undulating hillside embankment geometry flanking the highway.
 */
function createHillBankGeometry(
  side: 'left' | 'right',
  lengthZ: number,
  widthX: number
): THREE.BufferGeometry {
  const segX = 10;
  const segZ = 36;
  const geo = new THREE.PlaneGeometry(widthX, lengthZ, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    // Normalized distance outward from the highway edge (0 at road edge, 1 far out)
    const t =
      side === 'left'
        ? Math.max(0, (widthX / 2 - x) / widthX)
        : Math.max(0, (x + widthX / 2) / widthX);

    const slope = Math.pow(t, 1.35) * (side === 'left' ? 34 : 18);
    const wave =
      Math.sin(z * 0.022 + (side === 'left' ? 0 : 1.7)) * 4.5 * Math.min(1, t * 2) +
      Math.cos(z * 0.045 + x * 0.03) * 2.2 * t;
    pos.setY(i, Math.max(0, slope + wave));
  }
  geo.computeVertexNormals();
  return geo;
}

const MOOD_PALETTES: Record<
  HighwayMood,
  {
    skyTop: string;
    skyHorizon: string;
    fogColor: string;
    fogDensity: number;
    sunColor: number;
    sunIntensity: number;
    sunPos: [number, number, number];
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    fillIntensity: number;
    groundColor: number;
    hillColor: number;
    shoulderColor: number;
    barrierColor: number;
    poleColor: number;
    lampGlow: number;
    lampEmissiveIntensity: number;
  }
> = {
  day: {
    skyTop: '#4c88cc',
    skyHorizon: '#cfe3f5',
    fogColor: '#c5d8eb',
    fogDensity: 0.0046,
    sunColor: 0xfff3db,
    sunIntensity: 1.5,
    sunPos: [38, 52, 26],
    hemiSky: 0xe6f0fa,
    hemiGround: 0x62735f,
    hemiIntensity: 0.65,
    fillIntensity: 0.25,
    groundColor: 0x718c67,
    hillColor: 0x64815b,
    shoulderColor: 0xb7a78e,
    barrierColor: 0xcbd0d6,
    poleColor: 0x94a3b8,
    lampGlow: 0xfff8dc,
    lampEmissiveIntensity: 0.6,
  },
  dusk: {
    skyTop: '#1f2b42',
    skyHorizon: '#48566d',
    fogColor: '#48566b',
    fogDensity: 0.0058,
    sunColor: 0xffd1a3,
    sunIntensity: 1.15,
    sunPos: [34, 24, -22],
    hemiSky: 0x8ea3bf,
    hemiGround: 0x3b483d,
    hemiIntensity: 0.62,
    fillIntensity: 0.26,
    groundColor: 0x55644d,
    hillColor: 0x485647,
    shoulderColor: 0x938672,
    barrierColor: 0xaab1ba,
    poleColor: 0x8d99a6,
    lampGlow: 0xfef08a,
    lampEmissiveIntensity: 2.2,
  },
  night: {
    skyTop: '#081021',
    skyHorizon: '#162238',
    fogColor: '#131d30',
    fogDensity: 0.0072,
    sunColor: 0x9ab8e8,
    sunIntensity: 0.72,
    sunPos: [-24, 42, -20],
    hemiSky: 0x4d6282,
    hemiGround: 0x1a222d,
    hemiIntensity: 0.45,
    fillIntensity: 0.2,
    groundColor: 0x1e2920,
    hillColor: 0x18231c,
    shoulderColor: 0x3f3c37,
    barrierColor: 0x596370,
    poleColor: 0x526071,
    lampGlow: 0xfef08a,
    lampEmissiveIntensity: 3.1,
  },
};

/**
 * Clean, smooth TrainRadar-style 3D Indian divided highway scene:
 * - Multi-lane asphalt highway with dashed white lines & yellow shoulder line
 * - Opposite carriageway across a concrete median barrier
 * - Overhead double-arm highway streetlamps + green Indian NH gantry sign
 * - Rolling green hillside embankments & stylized trees lining both sides
 * - Day / Dusk / Night moods with crisp lighting and zero external API latency
 */
export function buildHighwayEnvironment(
  scene: THREE.Scene,
  highwayLabel: string,
  destinationName: string,
  maxAnisotropy: number
): HighwayEnvironmentRig {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  // Shift highway slightly right so the bus at x=0 rides squarely inside the left-hand Indian lane
  root.position.x = 1.1;
  scene.add(root);

  // Sky gradient dome
  const skyGeo = track(new THREE.SphereGeometry(420, 24, 16));
  const skyMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(MOOD_PALETTES.dusk.skyTop) },
        uHorizon: { value: new THREE.Color(MOOD_PALETTES.dusk.skyHorizon) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vLocal;
        void main() {
          vLocal = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uHorizon;
        varying vec3 vLocal;
        void main() {
          float h = clamp(vLocal.y * 1.45, 0.0, 1.0);
          gl_FragColor = vec4(mix(uHorizon, uTop, pow(h, 0.62)), 1.0);
        }
      `,
    })
  );
  root.add(new THREE.Mesh(skyGeo, skyMat));

  // Balanced lighting
  const hemiLight = new THREE.HemisphereLight(0x8ea3bf, 0x3b483d, 0.62);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffd1a3, 1.15);
  sunLight.position.set(34, 24, -22);
  sunLight.castShadow = false;
  scene.add(sunLight);

  const fillLight = new THREE.DirectionalLight(0x9fb8d8, 0.26);
  fillLight.position.set(-28, 22, 24);
  scene.add(fillLight);

  // Ground base
  const roadLen = 520;
  const mainWidth = 10.6;
  const oppWidth = 8.4;

  const groundGeo = track(new THREE.PlaneGeometry(760, 760));
  const groundMat = track(
    new THREE.MeshStandardMaterial({ color: 0x55644d, roughness: 0.96, metalness: 0 })
  );
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.18;
  root.add(ground);

  // Road asphalt textures per mood
  const mainTexDay = track(createHighwayAsphaltTexture('day', maxAnisotropy, true));
  const mainTexDusk = track(createHighwayAsphaltTexture('dusk', maxAnisotropy, true));
  const mainTexNight = track(createHighwayAsphaltTexture('night', maxAnisotropy, true));
  const oppTexDay = track(createHighwayAsphaltTexture('day', maxAnisotropy, false));
  const oppTexDusk = track(createHighwayAsphaltTexture('dusk', maxAnisotropy, false));
  const oppTexNight = track(createHighwayAsphaltTexture('night', maxAnisotropy, false));

  const mainRoadMat = track(
    new THREE.MeshStandardMaterial({ map: mainTexDusk, roughness: 0.92, metalness: 0.02 })
  );
  const oppRoadMat = track(
    new THREE.MeshStandardMaterial({ map: oppTexDusk, roughness: 0.94, metalness: 0.02 })
  );

  // Main carriageway (bus drives straight along center-left lane at x = 0)
  const mainRoadGeo = track(new THREE.PlaneGeometry(mainWidth, roadLen));
  const mUv = mainRoadGeo.attributes.uv;
  for (let i = 0; i < mUv.count; i++) mUv.setY(i, mUv.getY(i) * (roadLen / 18));
  mUv.needsUpdate = true;
  const mainRoad = new THREE.Mesh(mainRoadGeo, mainRoadMat);
  mainRoad.rotation.x = -Math.PI / 2;
  mainRoad.position.set(1.3, 0, 0);
  root.add(mainRoad);

  // Opposite carriageway on the left across the median barrier
  const oppRoadGeo = track(new THREE.PlaneGeometry(oppWidth, roadLen));
  const oUv = oppRoadGeo.attributes.uv;
  for (let i = 0; i < oUv.count; i++) oUv.setY(i, oUv.getY(i) * (roadLen / 18));
  oUv.needsUpdate = true;
  const oppRoad = new THREE.Mesh(oppRoadGeo, oppRoadMat);
  oppRoad.rotation.x = -Math.PI / 2;
  oppRoad.position.set(-9.4, -0.01, 0);
  root.add(oppRoad);

  // Tan/sandstone right highway shoulder strip
  const shoulderMat = track(
    new THREE.MeshStandardMaterial({ color: 0x938672, roughness: 0.96, metalness: 0 })
  );
  const shoulderGeo = track(new THREE.PlaneGeometry(3.4, roadLen));
  const shoulder = new THREE.Mesh(shoulderGeo, shoulderMat);
  shoulder.rotation.x = -Math.PI / 2;
  shoulder.position.set(8.2, -0.03, 0);
  root.add(shoulder);

  // Subtle concrete median divider curb/barrier between carriageways
  const barrierMat = track(
    new THREE.MeshStandardMaterial({ color: 0xaab1ba, roughness: 0.9, metalness: 0.04 })
  );
  const medianBaseGeo = track(new THREE.BoxGeometry(1.4, 0.34, roadLen));
  const medianBase = new THREE.Mesh(medianBaseGeo, barrierMat);
  medianBase.position.set(-4.65, 0.14, 0);
  root.add(medianBase);

  const medianWallGeo = track(new THREE.BoxGeometry(0.46, 0.72, roadLen));
  const medianWall = new THREE.Mesh(medianWallGeo, barrierMat);
  medianWall.position.set(-4.65, 0.52, 0);
  root.add(medianWall);

  // Rolling green hills flanking left & right
  const hillMat = track(
    new THREE.MeshStandardMaterial({ color: 0x485647, roughness: 0.97, metalness: 0 })
  );
  const leftHillGeo = track(createHillBankGeometry('left', 560, 140));
  const leftHill = new THREE.Mesh(leftHillGeo, hillMat);
  leftHill.position.set(-84, -0.2, 0);
  root.add(leftHill);

  const rightHillGeo = track(createHillBankGeometry('right', 560, 140));
  const rightHill = new THREE.Mesh(rightHillGeo, hillMat);
  rightHill.position.set(80, -0.2, 0);
  root.add(rightHill);

  // Scrolling roadside props: double-arm streetlamps, green overhead gantry sign, trees, reflector posts
  const scrollingLamps: THREE.Group[] = [];
  const poleMat = track(
    new THREE.MeshStandardMaterial({ color: 0x8d99a6, roughness: 0.45, metalness: 0.55 })
  );
  const lampHeadMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfef08a,
      emissiveIntensity: 2.2,
      roughness: 0.2,
      toneMapped: false,
    })
  );
  const poleGeo = track(new THREE.CylinderGeometry(0.11, 0.16, 8.6, 8));
  const armGeo = track(new THREE.BoxGeometry(4.4, 0.14, 0.14));
  const headGeo = track(new THREE.BoxGeometry(1.1, 0.16, 0.34));

  const lampSpacing = 44;
  const lampCount = 8;
  const lampSpan = lampSpacing * lampCount;
  for (let i = 0; i < lampCount; i++) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = 4.3;
    g.add(pole);

    const arm = new THREE.Mesh(armGeo, poleMat);
    arm.position.set(0, 8.55, 0);
    g.add(arm);

    const headR = new THREE.Mesh(headGeo, lampHeadMat);
    headR.position.set(2.0, 8.48, 0);
    g.add(headR);

    const headL = new THREE.Mesh(headGeo, lampHeadMat);
    headL.position.set(-2.0, 8.48, 0);
    g.add(headL);

    g.position.set(-4.65, 0.2, -lampSpan * 0.65 + i * lampSpacing);
    root.add(g);
    scrollingLamps.push(g);
  }

  // Green Indian NH Overhead Highway Gantry Sign
  const gantryGroup = new THREE.Group();
  const gantryLegGeo = track(new THREE.CylinderGeometry(0.22, 0.26, 8.4, 10));
  const legL = new THREE.Mesh(gantryLegGeo, poleMat);
  legL.position.set(-4.65, 4.2, 0);
  const legR = new THREE.Mesh(gantryLegGeo, poleMat);
  legR.position.set(7.4, 4.2, 0);
  const beamGeo = track(new THREE.BoxGeometry(12.6, 0.28, 0.28));
  const beam = new THREE.Mesh(beamGeo, poleMat);
  beam.position.set(1.38, 7.6, 0);
  const signTex = track(createGantrySignTexture(highwayLabel, destinationName, maxAnisotropy));
  const signGeo = track(new THREE.BoxGeometry(8.2, 2.05, 0.16));
  const signMat = track(
    new THREE.MeshStandardMaterial({
      map: signTex,
      roughness: 0.45,
      metalness: 0.08,
    })
  );
  const signBackMat = track(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.4 })
  );
  const signBoard = new THREE.Mesh(signGeo, [
    signBackMat,
    signBackMat,
    signBackMat,
    signBackMat,
    signMat,
    signBackMat,
  ]);
  signBoard.position.set(1.6, 7.55, 0.12);
  gantryGroup.add(legL, legR, beam, signBoard);
  gantryGroup.position.set(0, 0, -68);
  root.add(gantryGroup);

  // Subtle yellow edge reflector bollards on the right shoulder
  const bollardGeo = track(new THREE.BoxGeometry(0.16, 0.56, 0.12));
  const bollardMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfde047,
      emissive: 0xfacc15,
      emissiveIntensity: 0.45,
      roughness: 0.4,
    })
  );
  const bollards: THREE.Mesh[] = [];
  const bollardSpacing = 36;
  const bollardCount = 10;
  const bollardSpan = bollardSpacing * bollardCount;
  for (let i = 0; i < bollardCount; i++) {
    const b = new THREE.Mesh(bollardGeo, bollardMat);
    b.position.set(8.6, 0.25, -bollardSpan * 0.65 + i * bollardSpacing);
    root.add(b);
    bollards.push(b);
  }

  // Stylized smooth rounded green trees flanking both sides of the highway
  const treeGroups: { group: THREE.Group; baseZ: number }[] = [];
  const trunkGeo = track(new THREE.CylinderGeometry(0.24, 0.34, 3.2, 7));
  const trunkMat = track(new THREE.MeshStandardMaterial({ color: 0x5c4738, roughness: 0.96 }));
  const canopyGeo = track(new THREE.IcosahedronGeometry(2.1, 1));
  const canopyMats = [
    track(new THREE.MeshStandardMaterial({ color: 0x4f7f46, roughness: 0.92 })),
    track(new THREE.MeshStandardMaterial({ color: 0x5f9452, roughness: 0.92 })),
    track(new THREE.MeshStandardMaterial({ color: 0x3f6d3a, roughness: 0.92 })),
  ];

  const treeSpan = 280;
  const rand = seededRand(40219);
  for (let i = 0; i < 24; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const x = side === 1 ? 12.8 + rand() * 14 : -17.5 - rand() * 16;
    const baseZ = -treeSpan * 0.72 + (i / 24) * treeSpan;
    const s = 0.8 + rand() * 0.55;

    const tg = new THREE.Group();
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 1.6 * s;
    trunk.scale.set(s, s, s);
    tg.add(trunk);

    const cm = canopyMats[i % canopyMats.length];
    const mainLeaf = new THREE.Mesh(canopyGeo, cm);
    mainLeaf.position.set(0, 4.1 * s, 0);
    mainLeaf.scale.set(s * 1.1, s * 0.88, s * 1.05);
    tg.add(mainLeaf);

    const sideLeaf = new THREE.Mesh(canopyGeo, canopyMats[(i + 1) % canopyMats.length]);
    sideLeaf.position.set(0.8 * s, 3.6 * s, 0.3 * s);
    sideLeaf.scale.set(s * 0.72, s * 0.65, s * 0.72);
    tg.add(sideLeaf);

    tg.position.set(x, 0, baseZ);
    root.add(tg);
    treeGroups.push({ group: tg, baseZ });
  }

  const wrapLoop = (z: number, span: number, farZ: number): number => {
    let out = z;
    while (out > farZ + span) out -= span;
    while (out < farZ) out += span;
    return out;
  };

  const setRoadScroll = (distanceM: number) => {
    const uvOffset = -(distanceM / 18) % 1;
    mainTexDay.offset.y = uvOffset;
    mainTexDusk.offset.y = uvOffset;
    mainTexNight.offset.y = uvOffset;
    oppTexDay.offset.y = -uvOffset;
    oppTexDusk.offset.y = -uvOffset;
    oppTexNight.offset.y = -uvOffset;

    for (let i = 0; i < scrollingLamps.length; i++) {
      const z = -lampSpan * 0.65 + i * lampSpacing + distanceM;
      scrollingLamps[i].position.z = wrapLoop(z, lampSpan, -lampSpan * 0.65);
    }

    // Overhead gantry loops smoothly ahead of the bus
    const gantrySpan = 200;
    const gz = -68 + distanceM;
    gantryGroup.position.z = wrapLoop(gz, gantrySpan, -148);

    for (let i = 0; i < bollards.length; i++) {
      const bz = -bollardSpan * 0.65 + i * bollardSpacing + distanceM;
      bollards[i].position.z = wrapLoop(bz, bollardSpan, -bollardSpan * 0.65);
    }

    for (let i = 0; i < treeGroups.length; i++) {
      const tz = treeGroups[i].baseZ + distanceM;
      treeGroups[i].group.position.z = wrapLoop(tz, treeSpan, -treeSpan * 0.72);
    }
  };

  const setMood = (mood: HighwayMood) => {
    const p = MOOD_PALETTES[mood];
    skyMat.uniforms.uTop.value.set(p.skyTop);
    skyMat.uniforms.uHorizon.value.set(p.skyHorizon);
    scene.background = new THREE.Color(p.skyHorizon);
    scene.fog = new THREE.FogExp2(p.fogColor, p.fogDensity);

    sunLight.color.setHex(p.sunColor);
    sunLight.intensity = p.sunIntensity;
    sunLight.position.set(...p.sunPos);
    hemiLight.color.setHex(p.hemiSky);
    hemiLight.groundColor.setHex(p.hemiGround);
    hemiLight.intensity = p.hemiIntensity;
    fillLight.intensity = p.fillIntensity;

    groundMat.color.setHex(p.groundColor);
    hillMat.color.setHex(p.hillColor);
    shoulderMat.color.setHex(p.shoulderColor);
    barrierMat.color.setHex(p.barrierColor);
    poleMat.color.setHex(p.poleColor);

    lampHeadMat.color.setHex(p.lampGlow);
    lampHeadMat.emissive.setHex(p.lampGlow);
    lampHeadMat.emissiveIntensity = p.lampEmissiveIntensity;
    bollardMat.emissiveIntensity = mood === 'day' ? 0.1 : mood === 'dusk' ? 0.6 : 1.1;

    mainRoadMat.map = mood === 'day' ? mainTexDay : mood === 'dusk' ? mainTexDusk : mainTexNight;
    oppRoadMat.map = mood === 'day' ? oppTexDay : mood === 'dusk' ? oppTexDusk : oppTexNight;
    mainRoadMat.needsUpdate = true;
    oppRoadMat.needsUpdate = true;
  };

  setMood('dusk');

  return {
    setMood,
    setRoadScroll,
    dispose: () => {
      scene.remove(root);
      scene.remove(hemiLight);
      scene.remove(sunLight);
      scene.remove(fillLight);
      for (const d of disposables) d.dispose();
    },
  };
}
