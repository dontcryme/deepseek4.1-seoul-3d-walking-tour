declare module '@mkkellogg/gaussian-splats-3d' {
  import * as THREE from 'three';
  // v0.4.x API: DropInViewer is a THREE.Object3D; addSplatScene loads .ply splats.
  export class DropInViewer extends THREE.Object3D {
    constructor(options?: { maxSplats?: number; [key: string]: unknown });
    addSplatScene(url: string, options?: { showProgress?: boolean; [key: string]: unknown }): Promise<unknown>;
  }
}
