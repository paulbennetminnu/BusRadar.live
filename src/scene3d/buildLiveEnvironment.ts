import * as THREE from 'three';
import type { LiveSurroundingsResponse, OsmBuilding, OsmRoad } from '../types/surroundings';
import {
  createApplePoiSpriteTexture,
  createHighwayShieldTexture,
  createStreetBannerTexture,
} from './appleSprites';
import {
  distToPolylineM,
  eastNorthToBusFrame,
  snapHeadingToNearestRoad,
  type WeatherAtmosphere,
} from './geo3d';

export interface LiveEnvironmentRig {
  setAtmosphere: (atmo: WeatherAtmosphere) => void;
  setRoadScroll?: (distanceM: number) => void;
  dispose: () => void;
}

/**
 * Generates a crisp Apple Maps 3D–style matte asphalt road texture with clean
 * anti-aliased edge markings and subtle center dashed divider along UV V.
 */
function createAsphaltTexture(
  mood: 'day' | 'dusk' | 'night',
  hasCenterDash: boolean,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const base =
    mood === 'day' ? '#3d4550' : mood === 'dusk' ? '#2e3540' : '#1e2530';
  const grainLight =
    mood === 'day' ? 'rgba(255,255,255,0.032)' : 'rgba(255,255,255,0.018)';
  const grainDark =
    mood === 'day' ? 'rgba(15,23,42,0.065)' : 'rgba(0,0,0,0.08)';
  const edgeCol = mood === 'day' ? 'rgba(241,245,249,0.88)' : 'rgba(226,232,240,0.7)';
  const dashCol = mood === 'day' ? 'rgba(250,250,252,0.9)' : 'rgba(248,250,252,0.72)';

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);

  // Deterministic pseudo-random matte asphalt grain (avoids diagonal LCG striping)
  let seed = 0x9e3779b9;
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) % 10000) / 10000;
  };
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = i % 2 === 0 ? grainLight : grainDark;
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    ctx.fillRect(x, y, 2, 2);
  }

  // Crisp outer edge shoulder lines
  ctx.fillStyle = edgeCol;
  ctx.fillRect(8, 0, 5, 256);
  ctx.fillRect(243, 0, 5, 256);

  // Clean dashed lane centerline
  if (hasCenterDash) {
    ctx.fillStyle = dashCol;
    ctx.fillRect(125, 20, 6, 96);
    ctx.fillRect(125, 148, 6, 88);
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
 * Generates understated Apple Maps 3D architectural facade texture:
 * warm limestone / soft concrete / sandstone / cool slate with faint horizontal floor bands.
 */
function createArchitecturalFacadeTexture(
  baseHex: string,
  bandHex: string,
  windowAlpha: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);

  for (let row = 0; row < 4; row++) {
    const y = row * 32;
    ctx.fillStyle = bandHex;
    ctx.fillRect(0, y + 27, 128, 3);
    ctx.fillStyle = `rgba(51, 65, 85, ${windowAlpha})`;
    for (let col = 0; col < 4; col++) {
      ctx.fillRect(col * 32 + 6, y + 8, 20, 13);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  return tex;
}

/**
 * Builds a clean flat ribbon geometry along a 2D XZ polyline with accurate arc-length V UVs
 * so road markings wrap smoothly along real OSM bends without stretching or z-fighting.
 */
function buildRoadRibbonGeometry(
  pts: Array<{ x: number; z: number }>,
  width: number,
  yHeight: number,
  uvRepeatLengthM: number
): THREE.BufferGeometry | null {
  if (pts.length < 2) return null;
  const halfW = width / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let accumLen = 0;

  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const curr = pts[i];
    const next = pts[Math.min(pts.length - 1, i + 1)];

    if (i > 0) {
      accumLen += Math.hypot(curr.x - pts[i - 1].x, curr.z - pts[i - 1].z);
    }

    let dx = next.x - prev.x;
    let dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;

    // Perpendicular right vector
    const nx = -dz;
    const nz = dx;

    positions.push(
      curr.x - nx * halfW,
      yHeight,
      curr.z - nz * halfW,
      curr.x + nx * halfW,
      yHeight,
      curr.z + nz * halfW
    );
    const v = accumLen / uvRepeatLengthM;
    uvs.push(0, v, 1, v);

    if (i > 0) {
      const base = (i - 1) * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Clean TrainRadar-style 3D bus environment built with Apple Maps 3D vector structure:
 * - Clean matte architectural ground plane + real OSM green parks & flat water bodies
 * - Crisp 3D vector road network from real OSM road polylines (raised concrete sidewalks,
 *   dark slate asphalt, painted lane dashes) with the bus snapped dead-straight to its real lane
 * - Grounded, solid sunlit 3D OSM buildings with warm/cool matte facades, roof caps, and base plinths
 * - Real OSM trees + sparse park perimeter greenery
 * - Collision-free Apple Maps floating circular POI badges, highway shields, and street banner
 * - Zero muddy satellite smear, zero clipping poles, zero rain/water shaders.
 */
export function buildLiveEnvironment(
  scene: THREE.Scene,
  data: LiveSurroundingsResponse | null,
  busHeadingDeg: number,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): LiveEnvironmentRig {
  const disposables: { dispose: () => void }[] = [];
  const root = new THREE.Group();
  scene.add(root);

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Snap world frame to the real closest OSM road tangent so the bus always drives straight in its lane
  const snap = snapHeadingToNearestRoad(data?.roads ?? [], busHeadingDeg);
  const worldHeadingDeg = snap.headingDeg;
  const mainRoadWidth = Math.max(9.2, Math.min(18, snap.roadWidthM));
  const originShiftE = snap.snapped ? snap.offsetEastM : 0;
  const originShiftN = snap.snapped ? snap.offsetNorthM : 0;

  // Shift road centerline slightly right so the bus at x=0 drives cleanly inside the left-hand Indian lane
  const laneShiftX = mainRoadWidth >= 8.2 ? Math.min(2.15, mainRoadWidth * 0.21) : 0;
  root.position.x = laneShiftX;

  // Map real OSM east/north meters into bus-local frame shifted to road centerline
  const toLocal = (eastM: number, northM: number) =>
    eastNorthToBusFrame(eastM - originShiftE, northM - originShiftN, worldHeadingDeg);

  // Clean bright Apple Maps 3D sky dome
  const skyGeo = track(new THREE.SphereGeometry(520, 24, 16));
  const skyMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color('#4c84c9') },
        uHorizon: { value: new THREE.Color('#d7e6f7') },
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
          float h = clamp(vLocal.y * 1.4, 0.0, 1.0);
          gl_FragColor = vec4(mix(uHorizon, uTop, pow(h, 0.58)), 1.0);
        }
      `,
    })
  );
  root.add(new THREE.Mesh(skyGeo, skyMat));

  // Crisp sunlit 3/4 architectural lighting balanced against subtle scene.environment (never washed out!)
  const hemiLight = new THREE.HemisphereLight(0xe5effa, 0x6b7785, 0.56);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.42);
  sunLight.position.set(44, 58, 30);
  sunLight.castShadow = !isSoftwareGl;
  if (sunLight.castShadow) {
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 6;
    sunLight.shadow.camera.far = 180;
    const d = 64;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
  }
  scene.add(sunLight);

  const fillLight = new THREE.DirectionalLight(0xb2cff2, 0.24);
  fillLight.position.set(-34, 24, -30);
  scene.add(fillLight);

  // Clean matte Apple Maps 3D base ground plane (warm sage-gray urban base)
  const groundGeo = track(new THREE.PlaneGeometry(1400, 1400));
  const groundMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xcbd4c7,
      roughness: 0.96,
      metalness: 0.0,
    })
  );
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = -0.14;
  groundMesh.receiveShadow = true;
  root.add(groundMesh);

  // Subtle architectural grid texture on ground blocks for spatial depth like Apple Maps vector base
  const gridCanvas = document.createElement('canvas');
  gridCanvas.width = 256;
  gridCanvas.height = 256;
  const gCtx = gridCanvas.getContext('2d')!;
  gCtx.clearRect(0, 0, 256, 256);
  gCtx.strokeStyle = 'rgba(100, 116, 139, 0.08)';
  gCtx.lineWidth = 2;
  gCtx.strokeRect(0, 0, 256, 256);
  gCtx.strokeStyle = 'rgba(100, 116, 139, 0.04)';
  gCtx.beginPath();
  gCtx.moveTo(128, 0);
  gCtx.lineTo(128, 256);
  gCtx.moveTo(0, 128);
  gCtx.lineTo(256, 128);
  gCtx.stroke();
  const gridTex = track(new THREE.CanvasTexture(gridCanvas));
  gridTex.wrapS = THREE.RepeatWrapping;
  gridTex.wrapT = THREE.RepeatWrapping;
  gridTex.repeat.set(60, 60);
  const gridOverlayGeo = track(new THREE.PlaneGeometry(900, 900));
  const gridOverlayMat = track(
    new THREE.MeshBasicMaterial({
      map: gridTex,
      transparent: true,
      depthWrite: false,
    })
  );
  const gridOverlay = new THREE.Mesh(gridOverlayGeo, gridOverlayMat);
  gridOverlay.rotation.x = -Math.PI / 2;
  gridOverlay.position.y = -0.13;
  root.add(gridOverlay);

  // Shared road & sidewalk materials (clean vertical Y separation avoids fighting bus contact shadow)
  const sidewalkMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd4d8dc,
      roughness: 0.94,
      metalness: 0.0,
    })
  );
  const mainAsphaltTexDay = track(createAsphaltTexture('day', true, maxAnisotropy));
  const mainAsphaltTexDusk = track(createAsphaltTexture('dusk', true, maxAnisotropy));
  const mainAsphaltTexNight = track(createAsphaltTexture('night', true, maxAnisotropy));
  const sideAsphaltTexDay = track(createAsphaltTexture('day', false, maxAnisotropy));
  void sideAsphaltTexDay;

  const mainRoadMat = track(
    new THREE.MeshStandardMaterial({
      map: mainAsphaltTexDay,
      roughness: 0.94,
      metalness: 0.0,
    })
  );
  const sideRoadMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x5c6674,
      roughness: 0.95,
      metalness: 0.0,
    })
  );

  // 1. Dedicated straight main road corridor right underneath the bus (dead-straight TrainRadar feel!)
  const mainRoadLen = 720;
  const mainSwGeo = track(new THREE.PlaneGeometry(mainRoadWidth + 4.4, mainRoadLen));
  const mainSw = new THREE.Mesh(mainSwGeo, sidewalkMat);
  mainSw.rotation.x = -Math.PI / 2;
  mainSw.position.set(0, -0.045, 0);
  mainSw.receiveShadow = true;
  root.add(mainSw);

  const mainAsphaltGeo = track(new THREE.PlaneGeometry(mainRoadWidth, mainRoadLen));
  const mainRoadUvAttr = mainAsphaltGeo.attributes.uv;
  for (let i = 0; i < mainRoadUvAttr.count; i++) {
    mainRoadUvAttr.setY(i, mainRoadUvAttr.getY(i) * (mainRoadLen / 16));
  }
  mainRoadUvAttr.needsUpdate = true;
  const mainAsphalt = new THREE.Mesh(mainAsphaltGeo, mainRoadMat);
  mainAsphalt.rotation.x = -Math.PI / 2;
  mainAsphalt.position.set(0, 0.0, 0);
  mainAsphalt.receiveShadow = true;
  root.add(mainAsphalt);

  // Subtle curb strips along edges of main road for crisp architectural separation
  const curbMat = track(
    new THREE.MeshStandardMaterial({ color: 0xbac2cc, roughness: 0.9 })
  );
  const curbGeo = track(new THREE.BoxGeometry(0.28, 0.14, mainRoadLen));
  const leftCurb = new THREE.Mesh(curbGeo, curbMat);
  leftCurb.position.set(-(mainRoadWidth / 2 + 0.14), 0.03, 0);
  const rightCurb = new THREE.Mesh(curbGeo, curbMat);
  rightCurb.position.set(mainRoadWidth / 2 + 0.14, 0.03, 0);
  root.add(leftCurb, rightCurb);

  const buildingMaterials: THREE.MeshStandardMaterial[] = [];
  const parkMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x97c687,
      roughness: 0.95,
      metalness: 0.0,
    })
  );
  const waterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7ab8e3,
      roughness: 0.55,
      metalness: 0.06,
    })
  );
  const plinthMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x334155,
      transparent: true,
      opacity: 0.34,
    })
  );

  // Track real OSM road polylines in shifted local coordinates for building clearance checks
  const localRoadPolylines: Array<{ pts: Array<[number, number]>; halfW: number }> = [
    {
      pts: [
        [0, -240],
        [0, 240],
      ],
      halfW: mainRoadWidth / 2,
    },
  ];

  if (data && data.available) {
    // 2. Real OSM green parks & flat water bodies (Apple Maps vector style)
    const parkCenters: Array<{ x: number; z: number }> = [];
    for (const area of data.areas) {
      if (area.points.length < 3) continue;
      const localPts = area.points.map(([e, n]) => toLocal(e, n));
      const shape = new THREE.Shape();
      let cx = 0;
      let cz = 0;
      localPts.forEach((p, idx) => {
        if (idx === 0) shape.moveTo(p.x, -p.z);
        else shape.lineTo(p.x, -p.z);
        cx += p.x;
        cz += p.z;
      });
      shape.closePath();
      const geo = track(new THREE.ShapeGeometry(shape));
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, area.kind === 'water' ? waterMat : parkMat);
      mesh.position.y = area.kind === 'water' ? -0.09 : -0.07;
      mesh.receiveShadow = true;
      root.add(mesh);
      if (area.kind === 'park' || area.kind === 'grass') {
        parkCenters.push({ x: cx / localPts.length, z: cz / localPts.length });
      }
    }

    // 3. Real OSM secondary & cross road ribbons (raised sidewalks + crisp slate asphalt)
    for (const road of data.roads as OsmRoad[]) {
      if (road.points.length < 2) continue;
      const localPts = road.points.map(([e, n]) => toLocal(e, n));
      const isMajor =
        road.highway === 'motorway' ||
        road.highway === 'trunk' ||
        road.highway === 'primary' ||
        road.highway === 'secondary';
      const w = Math.max(4.6, Math.min(16, road.widthM || 6.4));

      // Skip segments directly overlapping the dedicated main straight corridor to avoid z-fighting
      const allOnMain = localPts.every((p) => Math.abs(p.x) < mainRoadWidth * 0.45);
      localRoadPolylines.push({
        pts: localPts.map((p) => [p.x, p.z]),
        halfW: w / 2,
      });
      if (allOnMain) continue;

      const swGeo = buildRoadRibbonGeometry(localPts, w + 2.8, -0.05, 16);
      if (swGeo) {
        track(swGeo);
        const swMesh = new THREE.Mesh(swGeo, sidewalkMat);
        swMesh.receiveShadow = true;
        root.add(swMesh);
      }

      const rGeo = buildRoadRibbonGeometry(localPts, w, isMajor ? -0.015 : -0.025, 16);
      if (rGeo) {
        track(rGeo);
        const rMesh = new THREE.Mesh(rGeo, isMajor ? mainRoadMat : sideRoadMat);
        rMesh.receiveShadow = true;
        root.add(rMesh);
      }
    }

    // 4. Grounded, sculptural Apple Maps 3D OSM buildings
    const palette = [
      { base: '#d6cbb9', band: '#beb19e', roof: 0xaaa090 },
      { base: '#c2ccd6', band: '#a8b5c2', roof: 0x9aa6b2 },
      { base: '#ddd0ba', band: '#c4b49a', roof: 0xb1a48e },
      { base: '#bac7d4', band: '#9fb0c0', roof: 0x92a0ae },
      { base: '#d2beaa', band: '#b8a28c', roof: 0xa69381 },
    ];
    const facadeMats = palette.map((p) => {
      const tex = track(createArchitecturalFacadeTexture(p.base, p.band, 0.24, maxAnisotropy));
      const mat = track(
        new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.92,
          metalness: 0.02,
          emissive: new THREE.Color(0xffe6b3),
          emissiveIntensity: 0.01,
        })
      );
      buildingMaterials.push(mat);
      return mat;
    });
    const roofMats = palette.map((p) =>
      track(
        new THREE.MeshStandardMaterial({
          color: p.roof,
          roughness: 0.94,
          metalness: 0.02,
        })
      )
    );
    const edgeMat = track(
      new THREE.LineBasicMaterial({
        color: 0x334155,
        transparent: true,
        opacity: 0.26,
      })
    );

    const rooftopDetails: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];

    for (let bi = 0; bi < data.buildings.length; bi++) {
      const b: OsmBuilding = data.buildings[bi];
      if (b.points.length < 3) continue;

      const localPts = b.points.map(([e, n]) => toLocal(e, n));
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let cx = 0;
      let cz = 0;
      for (const lp of localPts) {
        if (lp.x < minX) minX = lp.x;
        if (lp.x > maxX) maxX = lp.x;
        if (lp.z < minZ) minZ = lp.z;
        if (lp.z > maxZ) maxZ = lp.z;
        cx += lp.x;
        cz += lp.z;
      }
      cx /= localPts.length;
      cz /= localPts.length;

      // Strict road corridor guard so NO building ever sits on top of the bus or road lane
      const halfSpanX = Math.max(2, (maxX - minX) / 2);
      if (Math.abs(cx) < mainRoadWidth / 2 + halfSpanX * 0.45 + 2.6) continue;
      if (Math.hypot(cx, cz) < 12) continue;

      // Also skip buildings whose center falls right inside any other real OSM road
      let hitsRoad = false;
      for (let ri = 1; ri < localRoadPolylines.length; ri++) {
        const rd = localRoadPolylines[ri];
        if (distToPolylineM(cx, cz, rd.pts) < rd.halfW + 1.8) {
          hitsRoad = true;
          break;
        }
      }
      if (hitsRoad) continue;

      const shape = new THREE.Shape();
      for (let i = 0; i < localPts.length; i++) {
        const pt = localPts[i];
        if (i === 0) shape.moveTo(pt.x, -pt.z);
        else shape.lineTo(pt.x, -pt.z);
      }
      shape.closePath();

      const h = Math.max(4.4, Math.min(64, b.heightM));
      const bGeo = track(new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false }));
      bGeo.rotateX(-Math.PI / 2);

      const uvAttr = bGeo.attributes.uv;
      const posAttr = bGeo.attributes.position;
      const normAttr = bGeo.attributes.normal;
      for (let k = 0; k < uvAttr.count; k++) {
        if (Math.abs(normAttr.getY(k)) < 0.5) {
          const horizontal =
            Math.abs(normAttr.getX(k)) > Math.abs(normAttr.getZ(k))
              ? posAttr.getZ(k)
              : posAttr.getX(k);
          uvAttr.setXY(k, horizontal / 12, posAttr.getY(k) / 12);
        }
      }
      uvAttr.needsUpdate = true;

      const styleIdx = bi % palette.length;
      const bMesh = new THREE.Mesh(bGeo, [roofMats[styleIdx], facadeMats[styleIdx]]);
      bMesh.castShadow = !isSoftwareGl && bi < 50;
      bMesh.receiveShadow = true;
      root.add(bMesh);

      // Subtle architectural edge outline
      const eGeo = track(new THREE.EdgesGeometry(bGeo, 32));
      root.add(new THREE.LineSegments(eGeo, edgeMat));

      // Grounded base ambient-occlusion plinth so building feels firmly planted
      const pGeo = track(new THREE.ExtrudeGeometry(shape, { depth: 0.42, bevelEnabled: false }));
      pGeo.rotateX(-Math.PI / 2);
      const pMesh = new THREE.Mesh(pGeo, plinthMat);
      pMesh.position.y = -0.12;
      root.add(pMesh);

      if (rooftopDetails.length < 70 && maxX - minX > 7 && maxZ - minZ > 7) {
        rooftopDetails.push({
          x: cx + ((bi % 3) - 1) * 1.1,
          y: h + 0.55,
          z: cz + (((bi >> 1) % 3) - 1) * 1.1,
          sx: 1.6 + (bi % 3) * 0.45,
          sy: 1.0 + (bi % 2) * 0.4,
          sz: 1.5 + ((bi >> 2) % 3) * 0.45,
        });
      }
    }

    if (rooftopDetails.length > 0) {
      const rtGeo = track(new THREE.BoxGeometry(1, 1, 1));
      const rtMat = track(new THREE.MeshStandardMaterial({ color: 0xadb6c2, roughness: 0.88 }));
      const rtInst = new THREE.InstancedMesh(rtGeo, rtMat, rooftopDetails.length);
      const dummy = new THREE.Object3D();
      rooftopDetails.forEach((d, i) => {
        dummy.position.set(d.x, d.y, d.z);
        dummy.rotation.set(0, (i * 0.42) % Math.PI, 0);
        dummy.scale.set(d.sx, d.sy, d.sz);
        dummy.updateMatrix();
        rtInst.setMatrixAt(i, dummy.matrix);
      });
      rtInst.instanceMatrix.needsUpdate = true;
      root.add(rtInst);
    }

    // 5. Real OSM trees + subtle park center accents
    const treePositions: Array<{ x: number; z: number }> = data.trees
      .map((t) => toLocal(t.eastM, t.northM))
      .filter((p) => Math.abs(p.x) > mainRoadWidth / 2 + 2.2 && Math.hypot(p.x, p.z) < 165)
      .slice(0, 56);

    for (const pc of parkCenters.slice(0, 6)) {
      if (Math.abs(pc.x) > mainRoadWidth / 2 + 4) {
        treePositions.push({ x: pc.x - 4, z: pc.z - 3 }, { x: pc.x + 5, z: pc.z + 4 });
      }
    }

    if (treePositions.length > 0) {
      const trunkGeo = track(new THREE.CylinderGeometry(0.16, 0.24, 2.7, 6));
      const trunkMat = track(new THREE.MeshStandardMaterial({ color: 0x6b5240, roughness: 0.96 }));
      const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);

      const canopyGeo = track(new THREE.DodecahedronGeometry(2.2, 1));
      const canopyMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
      const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, treePositions.length);

      const dummy = new THREE.Object3D();
      const tint = new THREE.Color();
      const greens = [0x588e54, 0x4b7f48, 0x679e60, 0x3e6f3d];
      treePositions.forEach((p, i) => {
        const s = 0.8 + ((i * 31) % 100) / 190;
        dummy.position.set(p.x, 1.3 * s, p.z);
        dummy.scale.set(s, s, s);
        dummy.rotation.set(0, (i * 0.7) % Math.PI, 0);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x, 3.7 * s, p.z);
        dummy.scale.set(s * 1.15, s * 0.92, s * 1.15);
        dummy.updateMatrix();
        canopyInst.setMatrixAt(i, dummy.matrix);
        tint.setHex(greens[i % greens.length]);
        canopyInst.setColorAt(i, tint);
      });
      trunkInst.instanceMatrix.needsUpdate = true;
      canopyInst.instanceMatrix.needsUpdate = true;
      if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
      root.add(trunkInst, canopyInst);
    }

    // 6. Clean Apple Maps floating circular POI icon badges (spaced apart so zero clumping)
    const placedPois: Array<{ x: number; z: number }> = [];
    const candidatePois = data.pois
      .map((poi) => ({
        ...poi,
        local: toLocal(poi.eastM, poi.northM),
      }))
      .filter((p) => {
        const d = Math.hypot(p.local.x, p.local.z);
        return d > 14 && d < 155;
      })
      .sort((a, b) => Math.hypot(a.local.x, a.local.z) - Math.hypot(b.local.x, b.local.z));

    const maxPois = isSoftwareGl ? 8 : 14;
    for (const poi of candidatePois) {
      if (placedPois.length >= maxPois) break;
      const tooClose = placedPois.some((prev) => Math.hypot(prev.x - poi.local.x, prev.z - poi.local.z) < 20);
      if (tooClose) continue;
      placedPois.push({ x: poi.local.x, z: poi.local.z });

      const { texture, aspect } = createApplePoiSpriteTexture(
        poi.name,
        poi.category,
        maxAnisotropy
      );
      track(texture);
      const sMat = track(
        new THREE.SpriteMaterial({
          map: texture,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        })
      );
      const sprite = new THREE.Sprite(sMat);
      const h = 3.6;
      sprite.scale.set(h * aspect, h, 1);
      sprite.position.set(poi.local.x, 12.5 + (placedPois.length % 3) * 3.0, poi.local.z);
      sprite.renderOrder = 20;
      root.add(sprite);
    }

    // 7. Highway shields (main snapped road shield centered ahead over asphalt + cross-road shields)
    const shownRefs = new Set<string>();
    if (snap.roadRef) {
      shownRefs.add(snap.roadRef);
      const { texture, aspect } = createHighwayShieldTexture(snap.roadRef, maxAnisotropy);
      track(texture);
      const sMat = track(
        new THREE.SpriteMaterial({
          map: texture,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        })
      );
      const sprite = new THREE.Sprite(sMat);
      const h = 3.4;
      sprite.scale.set(h * aspect, h, 1);
      sprite.position.set(0, 4.6, -42);
      sprite.renderOrder = 22;
      root.add(sprite);
    }

    for (const road of data.roads) {
      if (shownRefs.size >= 3 || !road.ref || shownRefs.has(road.ref)) continue;
      let bestDist = Infinity;
      let bestPt: { x: number; z: number } | null = null;
      for (const [e, n] of road.points) {
        const lp = toLocal(e, n);
        const d = Math.hypot(lp.x, lp.z);
        if (d > 28 && d < 120 && d < bestDist) {
          bestDist = d;
          bestPt = lp;
        }
      }
      if (bestPt) {
        shownRefs.add(road.ref);
        const { texture, aspect } = createHighwayShieldTexture(road.ref, maxAnisotropy);
        track(texture);
        const sMat = track(
          new THREE.SpriteMaterial({
            map: texture,
            transparent: true,
            depthTest: false,
            depthWrite: false,
          })
        );
        const sprite = new THREE.Sprite(sMat);
        const h = 3.4;
        sprite.scale.set(h * aspect, h, 1);
        sprite.position.set(bestPt.x, 8.8, bestPt.z);
        sprite.renderOrder = 22;
        root.add(sprite);
      }
    }

    // 8. Street name banner cleanly positioned right over the road centerline ahead (never clipping buildings!)
    const activeStreetName = snap.roadName || data.streetName;
    if (activeStreetName) {
      const { texture, aspect } = createStreetBannerTexture(activeStreetName, maxAnisotropy);
      track(texture);
      const sMat = track(
        new THREE.SpriteMaterial({
          map: texture,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        })
      );
      const sprite = new THREE.Sprite(sMat);
      const h = 2.0;
      sprite.scale.set(h * aspect, h, 1);
      sprite.position.set(0, 0.5, -24);
      sprite.renderOrder = 18;
      root.add(sprite);
    }
  }

  const setRoadScroll = (distanceM: number) => {
    const offset = -(distanceM / 16) % 1;
    mainAsphaltTexDay.offset.y = offset;
    mainAsphaltTexDusk.offset.y = offset;
    mainAsphaltTexNight.offset.y = offset;
  };

  const setAtmosphere = (atmo: WeatherAtmosphere) => {
    skyMat.uniforms.uTop.value.set(atmo.skyTopHex);
    skyMat.uniforms.uHorizon.value.set(atmo.skyHorizonHex);
    scene.background = new THREE.Color(atmo.skyHorizonHex);
    scene.fog = new THREE.FogExp2(atmo.skyHorizonHex, atmo.fogDensity * 0.9);

    sunLight.color.setHex(atmo.sunColor);
    if (atmo.mood === 'day') {
      sunLight.intensity = 1.42;
      sunLight.position.set(44, 58, 30);
      hemiLight.color.setHex(0xe5effa);
      hemiLight.groundColor.setHex(0x6b7785);
      hemiLight.intensity = 0.56;
      fillLight.intensity = 0.24;
      groundMat.color.setHex(0xcbd4c7);
      sidewalkMat.color.setHex(0xd4d8dc);
      curbMat.color.setHex(0xbac2cc);
      parkMat.color.setHex(0x97c687);
      waterMat.color.setHex(0x7ab8e3);
      mainRoadMat.map = mainAsphaltTexDay;
      mainRoadMat.color.setHex(0xffffff);
      sideRoadMat.color.setHex(0x5c6674);
      plinthMat.opacity = 0.34;
    } else if (atmo.mood === 'dusk') {
      sunLight.intensity = 1.25;
      sunLight.position.set(46, 22, -26);
      hemiLight.color.setHex(0xb8c5d6);
      hemiLight.groundColor.setHex(0x334155);
      hemiLight.intensity = 0.55;
      fillLight.intensity = 0.25;
      groundMat.color.setHex(0x414d5c);
      sidewalkMat.color.setHex(0x525d6d);
      curbMat.color.setHex(0x647082);
      parkMat.color.setHex(0x344e3e);
      waterMat.color.setHex(0x395878);
      mainRoadMat.map = mainAsphaltTexDusk;
      mainRoadMat.color.setHex(0xffffff);
      sideRoadMat.color.setHex(0x475161);
      plinthMat.opacity = 0.38;
    } else {
      sunLight.intensity = 0.85;
      sunLight.position.set(-28, 44, -22);
      hemiLight.color.setHex(0x8aa0be);
      hemiLight.groundColor.setHex(0x1f2937);
      hemiLight.intensity = 0.48;
      fillLight.intensity = 0.22;
      groundMat.color.setHex(0x151e2c);
      sidewalkMat.color.setHex(0x253041);
      curbMat.color.setHex(0x334155);
      parkMat.color.setHex(0x1a2d24);
      waterMat.color.setHex(0x172b45);
      mainRoadMat.map = mainAsphaltTexNight;
      mainRoadMat.color.setHex(0xffffff);
      sideRoadMat.color.setHex(0x2a3546);
      plinthMat.opacity = 0.44;
    }
    mainRoadMat.needsUpdate = true;

    const bEmissive = atmo.mood === 'night' ? 0.25 : atmo.mood === 'dusk' ? 0.12 : 0.01;
    for (const m of buildingMaterials) m.emissiveIntensity = bEmissive;
  };

  return {
    setAtmosphere,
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
