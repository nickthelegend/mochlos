import type { ReactNode } from "react";

/** Natural size of each scene render, so the page never shifts while it loads. */
const SCENES = {
  rack: [1536, 316],
  crank: [1536, 742],
  vault: [1536, 764],
  hero: [976, 950],
} as const;

/**
 * Page header with a scene. The render's ground is the page colour, so the objects stand on
 * the page itself: no frame. "rack" is a shelf across the whole window; the others stand
 * beside the words and run off the right edge.
 */
export function SceneHead({ scene, title, lede, stats }: { scene: keyof typeof SCENES; title: ReactNode; lede: ReactNode; stats: ReactNode }) {
  const [w, h] = SCENES[scene];
  return (
    <header className={`scene scene-${scene}`}>
      <div className="scene-copy">
        <h1 tabIndex={-1}>{title}</h1>
        <p className="lede">{lede}</p>
      </div>
      <div className="scene-stats">{stats}</div>
      <img className="scene-img" src={`/art/scene/${scene}.webp`} alt="" width={w} height={h} fetchPriority="high" decoding="async" />
    </header>
  );
}
