import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

let cachedDraco: DRACOLoader | null = null;

function getDracoLoader(): DRACOLoader {
  if (!cachedDraco) {
    cachedDraco = new DRACOLoader();
    cachedDraco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  }
  return cachedDraco;
}

/**
 * Loads a user-selected .glb / .gltf 3D aircraft model, scales it cleanly to match the chosen
 * aircraft's wingspan, centers it on the pilot seat reference, and boosts PBR sky reflections.
 */
export async function loadCustomAircraftGlb(
  file: File,
  targetWingspanM: number
): Promise<THREE.Group> {
  const url = URL.createObjectURL(file);
  const loader = new GLTFLoader();
  loader.setDRACOLoader(getDracoLoader());

  try {
    const gltf = await loader.loadAsync(url);
    const root = new THREE.Group();
    root.name = `custom_glb_${file.name}`;
    const scene = gltf.scene;

    // Normalize scale so horizontal wingspan matches Fszoom's flight physics rig
    const box = new THREE.Box3().setFromObject(scene);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxHoriz = Math.max(0.01, size.x, size.z);
    const scale = targetWingspanM / maxHoriz;
    scene.scale.setScalar(scale);
    scene.position.set(
      -center.x * scale,
      -center.y * scale - 0.1,
      -center.z * scale
    );

    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (
            m instanceof THREE.MeshStandardMaterial ||
            m instanceof THREE.MeshPhysicalMaterial
          ) {
            m.envMapIntensity = 1.25;
            m.needsUpdate = true;
          }
        }
      }
    });

    root.add(scene);
    return root;
  } finally {
    URL.revokeObjectURL(url);
  }
}
