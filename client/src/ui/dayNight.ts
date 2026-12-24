import * as THREE from 'three';

const DAY_SKY = new THREE.Color(0xcde2f0);
const SUNSET_SKY = new THREE.Color(0xf0b284);
const NIGHT_SKY = new THREE.Color(0x1f2d47);

const DAY_FOG = new THREE.Color(0xd8e4e6);
const SUNSET_FOG = new THREE.Color(0xdca989);
const NIGHT_FOG = new THREE.Color(0x1c263b);

const DAY_SUN = new THREE.Color(0xfff1d6);
const SUNSET_SUN = new THREE.Color(0xff9d5c);
const MOON_LIGHT = new THREE.Color(0x9fb8e8);

/**
 * Smoothly blends sky, fog, sun/moon arc, and emissive stall/lamp bulbs based on in-game hour (0..24).
 */
export function applyDayNightLighting(
  hour: number,
  scene: THREE.Scene,
  sunLight: THREE.DirectionalLight,
  hemiLight: THREE.HemisphereLight,
  glowMaterials: readonly THREE.MeshStandardMaterial[],
  anchorX: number,
  anchorZ: number
): void {
  const h = ((hour % 24) + 24) % 24;
  // Sun height curve: -1 (midnight) -> +1 (noon)
  const sunAngle = ((h - 6) / 12) * Math.PI;
  const elevation = Math.sin(sunAngle);
  const daylight = THREE.MathUtils.clamp((elevation + 0.15) / 0.85, 0, 1);
  const sunsetBand = Math.max(0, 1 - Math.abs(elevation) / 0.32);

  const bg = scene.background as THREE.Color;
  bg.copy(NIGHT_SKY).lerp(DAY_SKY, daylight);
  if (sunsetBand > 0) bg.lerp(SUNSET_SKY, sunsetBand * 0.55);

  if (scene.fog instanceof THREE.FogExp2) {
    scene.fog.color.copy(NIGHT_FOG).lerp(DAY_FOG, daylight);
    if (sunsetBand > 0) scene.fog.color.lerp(SUNSET_FOG, sunsetBand * 0.45);
  }

  const arcRadius = 220;
  if (elevation >= -0.05) {
    sunLight.position.set(
      anchorX + Math.cos(sunAngle) * arcRadius,
      Math.max(40, Math.sin(sunAngle) * arcRadius + 40),
      anchorZ + 110
    );
    sunLight.color.copy(DAY_SUN).lerp(SUNSET_SUN, sunsetBand * 0.7);
    sunLight.intensity = 0.55 + daylight * 1.35;
  } else {
    sunLight.position.set(anchorX - 90, 160, anchorZ + 90);
    sunLight.color.copy(MOON_LIGHT);
    sunLight.intensity = 0.45;
  }

  hemiLight.intensity = 0.38 + daylight * 0.62;

  const emissive = THREE.MathUtils.lerp(1.7, 0.25, daylight);
  for (const mat of glowMaterials) {
    mat.emissiveIntensity = emissive;
  }
}
