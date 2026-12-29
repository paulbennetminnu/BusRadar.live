import * as THREE from 'three';
import type { BusState } from '../types/bus';
import {
  createContactShadowTexture,
  createLedBoardTexture,
  createSideBrandTexture,
  createVideoPosterTexture,
} from './textures';

export interface BusRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  headlightMeshes: THREE.Mesh[];
  headlightBeams: THREE.Mesh[];
  taillightMeshes: THREE.Mesh[];
  videoScreenMeshes: THREE.Mesh[];
  interiorGlow: THREE.MeshStandardMaterial;
  wheelRadius: number;
  length: number;
  setMood: (mood: 'day' | 'dusk' | 'night') => void;
  dispose: () => void;
}

function getOperatorBodyColor(bus: BusState): string {
  if (bus.sponsor?.color) return bus.sponsor.color;
  switch (bus.operatorCode) {
    case 'APSRTC':
      return bus.busClass.includes('Garuda') ? '#e2e8f0' : bus.busClass.includes('Express') ? '#dc2626' : '#0f766e';
    case 'TSRTC':
    case 'TGSRTC':
      return bus.busClass.includes('Metro Luxury') ? '#0284c7' : '#e11d48';
    case 'KSRTC':
      return bus.busClass.includes('Airavat') || bus.busClass.includes('Ambari') ? '#f1f5f9' : '#15803d';
    case 'BMTC':
      return bus.busClass.includes('Vajra') ? '#0284c7' : '#2563eb';
    case 'PMPML':
      return bus.busClass.includes('e-Bus') ? '#10b981' : '#f97316';
    case 'BEST':
      return '#dc2626';
    case 'DTC':
      return '#0ea5e9';
    case 'MTC':
      return '#0891b2';
    case 'MSRTC':
      return '#cbd5e1';
    case 'RSRTC':
      return '#b91c1c';
    default:
      return bus.serviceKind === 'city' ? '#06b6d4' : '#f59e0b';
  }
}

function getAccentStripeColor(bus: BusState, bodyColor: string): string {
  if (bus.sponsor) return '#ffffff';
  if (bodyColor === '#e2e8f0' || bodyColor === '#f1f5f9' || bodyColor === '#cbd5e1') {
    return bus.operatorCode === 'APSRTC' ? '#e11d48' : '#0284c7';
  }
  return '#f8fafc';
}

/**
 * Builds a clean, lightweight composite 3D Indian intercity coach or city bus
 * oriented forward along -Z with bottom-center grounded at y = 0.
 */
export function buildBusModel(
  bus: BusState,
  destinationName: string,
  maxAnisotropy: number,
  videoTexture?: THREE.VideoTexture | null
): BusRig {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const isCity = bus.serviceKind === 'city';
  const length = isCity ? 10.2 : 12.6;
  const width = 2.55;
  const wheelRadius = isCity ? 0.48 : 0.52;
  const chassisBottom = isCity ? 0.34 : 0.62;
  const bodyHeight = isCity ? 2.58 : 2.95;

  const primaryHex = getOperatorBodyColor(bus);
  const accentHex = getAccentStripeColor(bus, primaryHex);

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Soft contact shadow grounded flush under wheels (renders cleanly above satellite ground planes)
  const shadowTex = track(createContactShadowTexture());
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
    })
  );
  const shadowGeo = track(new THREE.PlaneGeometry(width + 2.8, length + 2.8));
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.035;
  shadowPlane.renderOrder = 3;
  root.add(shadowPlane);

  const paintMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(primaryHex),
      metalness: 0.28,
      roughness: 0.28,
      clearcoat: 0.72,
      clearcoatRoughness: 0.18,
    })
  );
  const roofMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe5e9f0,
      metalness: 0.12,
      roughness: 0.48,
    })
  );
  const darkTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x161b22,
      metalness: 0.22,
      roughness: 0.66,
    })
  );
  const chromeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.92,
      roughness: 0.16,
    })
  );
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x091322,
      metalness: 0.28,
      roughness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.84,
      envMapIntensity: 1.4,
    })
  );
  const interiorGlow = track(
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfbbf24,
      emissiveIntensity: 0.68,
      roughness: 0.8,
      metalness: 0,
    })
  );
  const stripeMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(accentHex),
      metalness: 0.2,
      roughness: 0.28,
      clearcoat: 0.65,
    })
  );
  const rubberMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x121417,
      metalness: 0.04,
      roughness: 0.88,
    })
  );
  // HDR Emissive materials (> 1.0 triggers selective UnrealBloomPass!)
  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xfff6d6,
      emissiveIntensity: 2.9,
      roughness: 0.1,
      toneMapped: false,
    })
  );
  const drlMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0xbae6fd,
      emissiveIntensity: 2.1,
      roughness: 0.12,
      toneMapped: false,
    })
  );
  const taillightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xff2a3a,
      emissive: 0xff2036,
      emissiveIntensity: 2.35,
      roughness: 0.2,
      toneMapped: false,
    })
  );
  const amberMarkerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.95,
      roughness: 0.22,
      toneMapped: false,
    })
  );

  // 1. Primary rounded lower/main bus hull via ExtrudeGeometry along X axis
  const shape = new THREE.Shape();
  const halfL = length / 2;
  const bot = 0;
  const top = bodyHeight;
  const frontRake = isCity ? 0.14 : 0.32;

  shape.moveTo(-halfL + 0.22, bot);
  shape.lineTo(halfL - 0.16, bot);
  shape.quadraticCurveTo(halfL, bot, halfL, bot + 0.25);
  shape.lineTo(halfL, top - 0.24);
  shape.quadraticCurveTo(halfL, top, halfL - 0.24, top);
  shape.lineTo(-halfL + 0.28 + frontRake, top);
  shape.quadraticCurveTo(-halfL + frontRake, top, -halfL + frontRake - 0.08, top - 0.34);
  shape.lineTo(-halfL + 0.04, top * 0.42);
  shape.quadraticCurveTo(-halfL, bot, -halfL + 0.22, bot);

  const hullGeo = track(
    new THREE.ExtrudeGeometry(shape, {
      depth: width - 0.16,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.08,
      bevelSegments: 3,
      curveSegments: 8,
    })
  );
  hullGeo.center();
  hullGeo.rotateY(-Math.PI / 2);

  const hullMesh = new THREE.Mesh(hullGeo, paintMat);
  hullMesh.position.set(0, chassisBottom + bodyHeight / 2, 0);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  bodyGroup.add(hullMesh);

  // 2. Dark under-chassis skirt / baggage bay seam
  const skirtGeo = track(new THREE.BoxGeometry(width - 0.06, isCity ? 0.22 : 0.36, length - 0.26));
  const skirtMesh = new THREE.Mesh(skirtGeo, darkTrimMat);
  skirtMesh.position.set(0, chassisBottom + (isCity ? 0.11 : 0.18), 0);
  skirtMesh.castShadow = true;
  bodyGroup.add(skirtMesh);

  // 3. Roof cap fairing
  const roofGeo = track(new THREE.BoxGeometry(width - 0.24, 0.16, length - 0.72));
  const roofMesh = new THREE.Mesh(roofGeo, roofMat);
  roofMesh.position.set(0, chassisBottom + bodyHeight + 0.06, 0.12);
  roofMesh.castShadow = true;
  bodyGroup.add(roofMesh);

  // 4. Rooftop AC condenser pods (intercity) or electric battery shroud (city)
  if (isCity) {
    const batGeo = track(new THREE.BoxGeometry(width - 0.68, 0.32, length * 0.44));
    const batMesh = new THREE.Mesh(batGeo, darkTrimMat);
    batMesh.position.set(0, chassisBottom + bodyHeight + 0.28, -0.35);
    batMesh.castShadow = true;
    bodyGroup.add(batMesh);

    const accentRoofGeo = track(new THREE.BoxGeometry(width - 0.64, 0.08, length * 0.44));
    const accentRoof = new THREE.Mesh(accentRoofGeo, stripeMat);
    accentRoof.position.set(0, chassisBottom + bodyHeight + 0.46, -0.35);
    bodyGroup.add(accentRoof);
  } else {
    const acGeo = track(new THREE.BoxGeometry(1.48, 0.36, 3.1));
    const acMesh = new THREE.Mesh(acGeo, roofMat);
    acMesh.position.set(0, chassisBottom + bodyHeight + 0.28, -0.8);
    acMesh.castShadow = true;
    bodyGroup.add(acMesh);

    const acVentGeo = track(new THREE.BoxGeometry(1.18, 0.08, 2.6));
    const acVent = new THREE.Mesh(acVentGeo, darkTrimMat);
    acVent.position.set(0, chassisBottom + bodyHeight + 0.48, -0.8);
    bodyGroup.add(acVent);

    const rearPodGeo = track(new THREE.BoxGeometry(1.3, 0.24, 1.5));
    const rearPod = new THREE.Mesh(rearPodGeo, roofMat);
    rearPod.position.set(0, chassisBottom + bodyHeight + 0.2, 3.1);
    bodyGroup.add(rearPod);
  }

  const hasVideoAd = Boolean(bus.sponsor?.adVideoUrl && videoTexture);

  // 5. Warm interior cabin glow core visible through side windows
  const glowH = hasVideoAd ? (isCity ? 1.18 : 1.24) : isCity ? 1.1 : 1.05;
  const glowGeo = track(new THREE.BoxGeometry(width - 0.28, glowH, length - 1.15));
  const glowMesh = new THREE.Mesh(glowGeo, interiorGlow);
  glowMesh.position.set(0, chassisBottom + bodyHeight - glowH / 2 - (hasVideoAd ? 0.18 : 0.36), 0.05);
  bodyGroup.add(glowMesh);

  // 6. Panoramic wrap-around side window band + structural pillars
  const winH = hasVideoAd ? (isCity ? 1.28 : 1.42) : isCity ? 1.24 : 1.14;
  const winY = hasVideoAd
    ? chassisBottom + bodyHeight - winH / 2 - 0.12
    : chassisBottom + bodyHeight - winH / 2 - 0.34;
  const winGeo = track(new THREE.BoxGeometry(width + 0.05, winH, length - 1.05));
  const winBand = new THREE.Mesh(winGeo, glassMat);
  winBand.position.set(0, winY, 0.14);
  bodyGroup.add(winBand);

  const pillarGeo = track(new THREE.BoxGeometry(width + 0.09, winH + 0.04, 0.12));
  if (hasVideoAd) {
    for (const edgeZ of [-length * 0.42, length * 0.44]) {
      const pillar = new THREE.Mesh(pillarGeo, darkTrimMat);
      pillar.position.set(0, winY, edgeZ);
      bodyGroup.add(pillar);
    }
  } else {
    const pillarCount = isCity ? 5 : 6;
    for (let i = 0; i < pillarCount; i++) {
      const z = -length * 0.36 + (i / (pillarCount - 1)) * (length * 0.78);
      const pillar = new THREE.Mesh(pillarGeo, darkTrimMat);
      pillar.position.set(0, winY, z);
      bodyGroup.add(pillar);
    }
  }

  // 6b. Enlarged 3x 16:9 LED video screens on both flanks with branded poster fallback
  const videoScreenMeshes: THREE.Mesh[] = [];
  if (hasVideoAd && bus.sponsor && videoTexture) {
    const screenH = isCity ? 1.14 : 1.28;
    const screenW = screenH * (16 / 9);
    const screenCount = 3;
    const screenGap = isCity ? 0.18 : 0.24;
    const totalSpan = screenCount * screenW + (screenCount - 1) * screenGap;
    const startZ = 0.14 - totalSpan / 2 + screenW / 2;

    const bezelGeo = track(new THREE.PlaneGeometry(screenW + 0.1, screenH + 0.1));
    const bezelMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x090d14,
        roughness: 0.34,
        metalness: 0.45,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const screenGeo = track(new THREE.PlaneGeometry(screenW, screenH));
    const posterTex = track(
      createVideoPosterTexture(
        bus.sponsor.brandName,
        bus.sponsor.tagline?.trim() || '',
        bus.sponsor.domain,
        primaryHex,
        maxAnisotropy
      )
    );
    const posterMat = track(
      new THREE.MeshBasicMaterial({
        map: posterTex,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    const videoMat = track(
      new THREE.MeshBasicMaterial({
        map: videoTexture,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );

    const frameBarGeo = track(new THREE.BoxGeometry(width + 0.14, 0.045, totalSpan + 0.22));
    const frameBarMat = track(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(primaryHex),
        emissive: new THREE.Color(primaryHex),
        emissiveIntensity: 1.35,
        roughness: 0.25,
        toneMapped: false,
      })
    );
    const topBar = new THREE.Mesh(frameBarGeo, frameBarMat);
    topBar.position.set(0, winY + screenH / 2 + 0.05, 0.14);
    bodyGroup.add(topBar);
    const botBar = new THREE.Mesh(frameBarGeo, frameBarMat);
    botBar.position.set(0, winY - screenH / 2 - 0.05, 0.14);
    bodyGroup.add(botBar);

    for (let i = 0; i < screenCount; i++) {
      const sz = startZ + i * (screenW + screenGap);
      for (const side of [1, -1] as const) {
        const rotY = side === 1 ? Math.PI / 2 : -Math.PI / 2;

        const bezel = new THREE.Mesh(bezelGeo, bezelMat);
        bezel.position.set(side * (width / 2 + 0.055), winY, sz);
        bezel.rotation.y = rotY;
        bodyGroup.add(bezel);

        const poster = new THREE.Mesh(screenGeo, posterMat);
        poster.position.set(side * (width / 2 + 0.068), winY, sz);
        poster.rotation.y = rotY;
        bodyGroup.add(poster);

        const screen = new THREE.Mesh(screenGeo, videoMat);
        screen.position.set(side * (width / 2 + 0.078), winY, sz);
        screen.rotation.y = rotY;
        screen.visible = false;
        bodyGroup.add(screen);
        videoScreenMeshes.push(screen);
      }
    }
  }

  // 7. Side livery & sponsor lower branding panels
  const brandTitle = bus.sponsor?.brandName ?? bus.operatorName;
  const brandSub = bus.sponsor
    ? bus.sponsor.tagline?.trim() || `AD · ${bus.serviceNumber}`
    : `${bus.serviceNumber} · ${bus.busClass}`;
  const sideTex = track(
    createSideBrandTexture(brandTitle, brandSub, primaryHex, Boolean(bus.sponsor), maxAnisotropy)
  );
  const sidePanelMat = track(
    new THREE.MeshPhysicalMaterial({
      map: sideTex,
      roughness: 0.3,
      metalness: 0.18,
      clearcoat: 0.55,
      clearcoatRoughness: 0.2,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const panelH = hasVideoAd ? (isCity ? 0.56 : 0.78) : isCity ? 0.62 : 0.84;
  const panelW = panelH * (1024 / 192);
  const sidePanelGeo = track(new THREE.PlaneGeometry(panelW, panelH));
  const panelY = hasVideoAd
    ? chassisBottom + (isCity ? 0.82 : 0.90)
    : chassisBottom + (isCity ? 0.86 : 1.02);

  const rightPanel = new THREE.Mesh(sidePanelGeo, sidePanelMat);
  rightPanel.position.set(width / 2 + 0.095, panelY, 0.12);
  rightPanel.rotation.y = Math.PI / 2;
  bodyGroup.add(rightPanel);

  const leftPanel = new THREE.Mesh(sidePanelGeo, sidePanelMat);
  leftPanel.position.set(-width / 2 - 0.095, panelY, 0.12);
  leftPanel.rotation.y = -Math.PI / 2;
  bodyGroup.add(leftPanel);

  const flankStripeGeo = track(
    new THREE.BoxGeometry(width + 0.11, hasVideoAd ? 0.075 : 0.11, length - 0.42)
  );
  const flankStripe = new THREE.Mesh(flankStripeGeo, stripeMat);
  flankStripe.position.set(0, hasVideoAd ? winY - winH / 2 - 0.055 : winY - winH / 2 - 0.08, 0.02);
  bodyGroup.add(flankStripe);

  // 8. Front panoramic windshield
  const frontGlassGeo = track(new THREE.BoxGeometry(width - 0.22, isCity ? 1.56 : 1.72, 0.14));
  const frontGlass = new THREE.Mesh(frontGlassGeo, glassMat);
  frontGlass.position.set(0, chassisBottom + bodyHeight - 1.15, -length / 2 + 0.06);
  frontGlass.rotation.x = isCity ? 0.06 : 0.12;
  bodyGroup.add(frontGlass);

  // Front LED route destination display (HDR emissive)
  const ledTex = track(
    createLedBoardTexture(
      bus.serviceNumber,
      destinationName,
      bus.serviceKind === 'city' ? '#22d3ee' : '#34d399',
      maxAnisotropy
    )
  );
  const ledMat = track(
    new THREE.MeshStandardMaterial({
      map: ledTex,
      emissiveMap: ledTex,
      emissive: 0xffffff,
      emissiveIntensity: 1.55,
      roughness: 0.2,
      toneMapped: false,
    })
  );
  const ledGeo = track(new THREE.PlaneGeometry(1.78, 0.34));
  const ledBoard = new THREE.Mesh(ledGeo, ledMat);
  ledBoard.position.set(0, chassisBottom + bodyHeight - 0.46, -length / 2 - 0.04);
  ledBoard.rotation.y = Math.PI;
  bodyGroup.add(ledBoard);

  // 9. Rear window + glowing taillights + high-mount brake strip
  const rearGlassGeo = track(new THREE.BoxGeometry(width - 0.56, 0.96, 0.12));
  const rearGlass = new THREE.Mesh(rearGlassGeo, glassMat);
  rearGlass.position.set(0, winY + 0.05, length / 2 + 0.03);
  bodyGroup.add(rearGlass);

  const rearBumperGeo = track(new THREE.BoxGeometry(width + 0.04, 0.28, 0.2));
  const rearBumper = new THREE.Mesh(rearBumperGeo, darkTrimMat);
  rearBumper.position.set(0, chassisBottom + 0.16, length / 2 + 0.06);
  bodyGroup.add(rearBumper);

  const taillightMeshes: THREE.Mesh[] = [];
  const tailGeo = track(new THREE.BoxGeometry(0.46, 0.2, 0.08));
  for (const sx of [-0.94, 0.94]) {
    const tl = new THREE.Mesh(tailGeo, taillightMat);
    tl.position.set(sx, chassisBottom + 0.62, length / 2 + 0.09);
    bodyGroup.add(tl);
    taillightMeshes.push(tl);
  }
  const brakeBarGeo = track(new THREE.BoxGeometry(1.2, 0.08, 0.06));
  const brakeBar = new THREE.Mesh(brakeBarGeo, taillightMat);
  brakeBar.position.set(0, chassisBottom + bodyHeight - 0.18, length / 2 + 0.08);
  bodyGroup.add(brakeBar);
  taillightMeshes.push(brakeBar);

  // 10. Front chrome bumper grille + LED headlights + DRL strips + volumetric GLSL cones
  const grilleGeo = track(new THREE.BoxGeometry(1.22, 0.34, 0.1));
  const grille = new THREE.Mesh(grilleGeo, chromeMat);
  grille.position.set(0, chassisBottom + 0.32, -length / 2 - 0.09);
  bodyGroup.add(grille);

  const drlGeo = track(new THREE.BoxGeometry(0.52, 0.05, 0.07));
  for (const sx of [-0.88, 0.88]) {
    const drl = new THREE.Mesh(drlGeo, drlMat);
    drl.position.set(sx, chassisBottom + 0.52, -length / 2 - 0.08);
    bodyGroup.add(drl);
  }

  const headlightMeshes: THREE.Mesh[] = [];
  const headlightBeams: THREE.Mesh[] = [];
  const hlGeo = track(new THREE.BoxGeometry(0.38, 0.16, 0.08));
  const beamGeo = track(new THREE.ConeGeometry(1.55, 13, 18, 1, true));
  beamGeo.rotateX(Math.PI / 2);
  beamGeo.translate(0, 0, -6.5);
  const beamMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    })
  );

  for (const sx of [-0.92, 0.92]) {
    const hl = new THREE.Mesh(hlGeo, headlightMat);
    hl.position.set(sx, chassisBottom + 0.38, -length / 2 - 0.09);
    bodyGroup.add(hl);
    headlightMeshes.push(hl);

    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(sx, chassisBottom + 0.36, -length / 2 - 0.12);
    beam.visible = false;
    bodyGroup.add(beam);
    headlightBeams.push(beam);
  }

  // Amber roof marker lights
  const markerGeo = track(new THREE.BoxGeometry(0.14, 0.06, 0.07));
  for (const sx of [-0.88, 0, 0.88]) {
    const mk = new THREE.Mesh(markerGeo, amberMarkerMat);
    mk.position.set(sx, chassisBottom + bodyHeight + 0.08, -length / 2 + 0.42);
    bodyGroup.add(mk);
  }

  // 11. Extended front side-view mirrors on arms
  const armGeo = track(new THREE.BoxGeometry(0.34, 0.05, 0.05));
  const mirGeo = track(new THREE.BoxGeometry(0.12, 0.44, 0.16));
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(armGeo, darkTrimMat);
    arm.position.set(side * (width / 2 + 0.16), chassisBottom + bodyHeight - 0.72, -length / 2 + 0.35);
    bodyGroup.add(arm);

    const mir = new THREE.Mesh(mirGeo, darkTrimMat);
    mir.position.set(side * (width / 2 + 0.32), chassisBottom + bodyHeight - 0.88, -length / 2 + 0.3);
    bodyGroup.add(mir);
  }

  // 12. Rotating wheels + metallic rims (multi-axle sleeper vs 2-axle city bus)
  const wheels: THREE.Object3D[] = [];
  const tireGeo = track(new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.32, 24));
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = track(new THREE.CylinderGeometry(wheelRadius * 0.56, wheelRadius * 0.56, 0.35, 16));
  rimGeo.rotateZ(Math.PI / 2);
  const hubGeo = track(new THREE.CylinderGeometry(wheelRadius * 0.18, wheelRadius * 0.18, 0.39, 12));
  hubGeo.rotateZ(Math.PI / 2);

  const axleZs = isCity ? [-length * 0.31, length * 0.28] : [-length * 0.32, length * 0.22, length * 0.34];
  for (const az of axleZs) {
    for (const side of [-1, 1]) {
      const wheelGrp = new THREE.Group();
      wheelGrp.position.set(side * (width / 2 - 0.04), wheelRadius, az);

      const tire = new THREE.Mesh(tireGeo, rubberMat);
      tire.castShadow = true;
      wheelGrp.add(tire);

      const rim = new THREE.Mesh(rimGeo, chromeMat);
      wheelGrp.add(rim);

      const hub = new THREE.Mesh(hubGeo, darkTrimMat);
      wheelGrp.add(hub);

      root.add(wheelGrp);
      wheels.push(wheelGrp);
    }
  }

  // Dark inner wheel-arch housings for depth
  const archGeo = track(new THREE.BoxGeometry(0.46, wheelRadius * 1.15, wheelRadius * 2.35));
  for (const az of axleZs) {
    for (const side of [-1, 1]) {
      const arch = new THREE.Mesh(archGeo, darkTrimMat);
      arch.position.set(side * (width / 2 - 0.2), wheelRadius + 0.06, az);
      bodyGroup.add(arch);
    }
  }

  return {
    group: root,
    bodyGroup,
    wheels,
    headlightMeshes,
    headlightBeams,
    taillightMeshes,
    videoScreenMeshes,
    interiorGlow,
    wheelRadius,
    length,
    setMood: (mood: 'day' | 'dusk' | 'night') => {
      beamMat.opacity = 0;
      for (const b of headlightBeams) b.visible = false;
      if (mood === 'day') {
        interiorGlow.emissiveIntensity = 0.12;
        headlightMat.emissiveIntensity = 0.85;
        taillightMat.emissiveIntensity = 0.9;
      } else if (mood === 'dusk') {
        interiorGlow.emissiveIntensity = 0.65;
        headlightMat.emissiveIntensity = 1.7;
        taillightMat.emissiveIntensity = 1.5;
      } else {
        interiorGlow.emissiveIntensity = 1.0;
        headlightMat.emissiveIntensity = 2.0;
        taillightMat.emissiveIntensity = 1.7;
      }
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
