import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { gamesCatalog } from '../src/data/gamesCatalog';
import { GAME_BLENDER_ASSETS, getGameBlenderAsset } from '../src/data/gameBlenderAssets';

const publicDir = path.resolve(__dirname, '../public');

describe('Blender 5.2 3D Asset Coverage — ครบ 100% ทุกเกมในแคตตาล็อก', () => {
  it('ทุกเกมใน gamesCatalog มีรายการ Blender 3D asset และไฟล์จริงอยู่ใน public/', () => {
    expect(gamesCatalog.length).toBeGreaterThanOrEqual(42);
    for (const game of gamesCatalog) {
      expect(GAME_BLENDER_ASSETS[game.id], `missing GAME_BLENDER_ASSETS for ${game.id}`).toBeDefined();
      const spec = getGameBlenderAsset(game.id);
      const emblemPath = path.join(publicDir, spec.emblem.replace(/^\//, ''));
      expect(fs.existsSync(emblemPath), `missing emblem file on disk: ${spec.emblem}`).toBe(true);
      if (spec.blenderCover) {
        const coverPath = path.join(publicDir, spec.blenderCover.replace(/^\//, ''));
        expect(fs.existsSync(coverPath), `missing cover file on disk: ${spec.blenderCover}`).toBe(true);
      }
    }
  });

  it('โมเดล .glb จาก Blender 5.2 สำหรับเกม 3D มีไฟล์จริงครบ', () => {
    const glbs = [
      'models/games/runner_robot.glb',
      'models/games/runner_barrier.glb',
      'models/games/runner_goal_flag.glb',
      'models/games/tunnel_ship.glb',
      'models/games/tunnel_ring.glb',
    ];
    for (const rel of glbs) {
      const full = path.join(publicDir, rel);
      expect(fs.existsSync(full), `missing GLB: ${rel}`).toBe(true);
      expect(fs.statSync(full).size).toBeGreaterThan(1000);
    }
  });
});
