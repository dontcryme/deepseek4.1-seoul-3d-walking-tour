import { useThree } from '@react-three/fiber';

export function Debug() {
  const { scene, camera, gl } = useThree();
  if (typeof window !== 'undefined') {
    (window as unknown as { __scene: typeof scene }).__scene = scene;
    (window as unknown as { __camera: typeof camera }).__camera = camera;
    (window as unknown as { __gl: typeof gl }).__gl = gl;
  }
  return null;
}
